import Foundation
import Capacitor
import AVFoundation
import MediaPlayer
import UIKit

struct SonaQueueItem {
    let id: String
    let url: URL
    let title: String
    let artist: String
    let album: String
    let artworkURL: URL?
    let duration: Double
}

/**
 * AVPlayer-based playback engine.
 *
 * Audio playback, queue advance and lock-screen controls live here rather than
 * in the WebView, so they keep working while iOS suspends the app in the
 * background. The JS player stays the source of truth for the queue and
 * mirrors it through `syncQueue`; the engine reports back when it moves on its
 * own (track finished, lock-screen next / previous).
 */
final class SonaAudioEngine {
    var onEvent: ((String, [String: Any]?) -> Void)?

    private let player = AVPlayer()
    private var items: [SonaQueueItem] = []
    private var currentIndex = -1
    private var repeatMode = "off"
    private var requestedId: String?
    private var wantsToPlay = false
    private var didEnd = false
    private var lastNotifiedPlaying: Bool?
    private var artworkCache: [String: UIImage] = [:]
    private var artworkLoading: Set<String> = []
    private var endObserver: NSObjectProtocol?
    private var interruptionObserver: NSObjectProtocol?

    init() {
        configureAudioSession()
        observeInterruptions()
        observeEndOfTrack()
    }

    deinit {
        if let endObserver {
            NotificationCenter.default.removeObserver(endObserver)
        }
        if let interruptionObserver {
            NotificationCenter.default.removeObserver(interruptionObserver)
        }
    }

    // MARK: - Session & observers

    private func configureAudioSession() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [])
    }

    private func activateSession() {
        try? AVAudioSession.sharedInstance().setActive(true)
    }

    private func observeEndOfTrack() {
        endObserver = NotificationCenter.default.addObserver(
            forName: .AVPlayerItemDidPlayToEndTime,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let self, let item = notification.object as? AVPlayerItem,
                  item === self.player.currentItem else { return }
            self.handleEnded()
        }
    }

    private func observeInterruptions() {
        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { [weak self] notification in
            guard let self,
                  let rawType = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                  let type = AVAudioSession.InterruptionType(rawValue: rawType) else { return }
            if type == .began {
                self.wantsToPlay = false
                self.player.pause()
                self.emitStateIfChanged(force: true)
                self.updateNowPlaying()
            } else if type == .ended {
                let rawOptions = notification.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
                let options = AVAudioSession.InterruptionOptions(rawValue: rawOptions)
                if options.contains(.shouldResume), !self.items.isEmpty, self.currentIndex >= 0 {
                    self.wantsToPlay = true
                    self.didEnd = false
                    self.activateSession()
                    self.player.play()
                    self.emitStateIfChanged(force: true)
                    self.updateNowPlaying()
                }
            }
        }
    }

    // MARK: - Remote commands

    func setupRemoteCommands() {
        let center = MPRemoteCommandCenter.shared()
        center.playCommand.addTarget { [weak self] _ in
            guard let self else { return .commandFailed }
            _ = self.play()
            return .success
        }
        center.pauseCommand.addTarget { [weak self] _ in
            guard let self else { return .commandFailed }
            _ = self.pause()
            return .success
        }
        center.togglePlayPauseCommand.addTarget { [weak self] _ in
            guard let self else { return .commandFailed }
            if self.effectivePlaying() {
                _ = self.pause()
            } else {
                _ = self.play()
            }
            return .success
        }
        center.nextTrackCommand.addTarget { [weak self] _ in
            guard let self else { return .commandFailed }
            self.nextFromSystem()
            return .success
        }
        center.previousTrackCommand.addTarget { [weak self] _ in
            guard let self else { return .commandFailed }
            self.previousFromSystem()
            return .success
        }
        center.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let self, let positionEvent = event as? MPChangePlaybackPositionCommandEvent else {
                return .commandFailed
            }
            _ = self.seek(to: positionEvent.positionTime)
            return .success
        }
    }

    // MARK: - URL resolution

    func resolveURL(_ raw: String) -> URL? {
        if raw.hasPrefix("sona-cache:") {
            let relative = String(raw.dropFirst("sona-cache:".count))
            let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            return caches.appendingPathComponent(relative)
        }
        if raw.hasPrefix("/demo/") {
            let relative = String(raw.dropFirst(1)) // "demo/file.flac"
            let fileName = (relative as NSString).lastPathComponent
            let directory = (relative as NSString).deletingLastPathComponent
            if let bundled = Bundle.main.url(forResource: fileName, withExtension: nil, subdirectory: directory) {
                return bundled
            }
            let fallback = URL(fileURLWithPath: Bundle.main.bundlePath)
                .appendingPathComponent("public")
                .appendingPathComponent(relative)
            if FileManager.default.fileExists(atPath: fallback.path) {
                return fallback
            }
            return nil
        }
        return URL(string: raw)
    }

    // MARK: - Helpers

    var hasActiveQueue: Bool {
        return !items.isEmpty && currentItem() != nil
    }

    private func effectivePlaying() -> Bool {
        return wantsToPlay && player.currentItem != nil && !didEnd
    }

    private func currentItem() -> SonaQueueItem? {
        guard currentIndex >= 0, currentIndex < items.count else { return nil }
        return items[currentIndex]
    }

    private func effectiveDuration() -> Double {
        let playerDuration = player.currentItem?.duration ?? .indefinite
        if playerDuration.isNumeric {
            let seconds = CMTimeGetSeconds(playerDuration)
            if seconds.isFinite, seconds > 0 { return seconds }
        }
        return currentItem()?.duration ?? 0
    }

    private func currentPosition() -> Double {
        if didEnd { return 0 }
        let seconds = CMTimeGetSeconds(player.currentTime())
        return seconds.isFinite && seconds > 0 ? seconds : 0
    }

    private func bufferedPosition() -> Double {
        guard let item = player.currentItem else { return 0 }
        var end = 0.0
        for value in item.loadedTimeRanges {
            let range = value.timeRangeValue
            let rangeEnd = CMTimeGetSeconds(CMTimeAdd(range.start, range.duration))
            if rangeEnd.isFinite {
                end = max(end, rangeEnd)
            }
        }
        return end
    }

    private func emptyState() -> [String: Any] {
        return [
            "currentId": NSNull(),
            "currentIndex": -1,
            "position": 0.0,
            "duration": 0.0,
            "buffered": 0.0,
            "isPlaying": false,
            "ended": false
        ]
    }

    private func stateToDict() -> [String: Any] {
        let item = currentItem()
        return [
            "currentId": item?.id ?? NSNull(),
            "currentIndex": currentIndex,
            "position": currentPosition(),
            "duration": effectiveDuration(),
            "buffered": bufferedPosition(),
            "isPlaying": effectivePlaying(),
            "ended": didEnd
        ]
    }

    func timePayload() -> [String: Any] {
        return [
            "position": currentPosition(),
            "duration": effectiveDuration(),
            "buffered": bufferedPosition()
        ]
    }

    private func emitStateIfChanged(force: Bool = false, ended: Bool? = nil) {
        let playing = effectivePlaying()
        if !force, let last = lastNotifiedPlaying, last == playing, ended == nil {
            return
        }
        lastNotifiedPlaying = playing
        let item = currentItem()
        onEvent?("state", [
            "isPlaying": playing,
            "ended": ended ?? didEnd,
            "position": currentPosition(),
            "currentId": item?.id ?? NSNull(),
            "currentIndex": currentIndex
        ])
    }

    private func emitTrack() {
        onEvent?("track", stateToDict())
    }

    // MARK: - Now Playing

    private func artwork(for item: SonaQueueItem) -> UIImage? {
        guard let url = item.artworkURL else { return nil }
        let key = url.absoluteString
        if let cached = artworkCache[key] { return cached }
        if artworkLoading.contains(key) { return nil }
        artworkLoading.insert(key)
        DispatchQueue.global(qos: .utility).async { [weak self] in
            var image: UIImage?
            if url.isFileURL {
                image = UIImage(contentsOfFile: url.path)
            } else if let data = try? Data(contentsOf: url) {
                image = UIImage(data: data)
            }
            DispatchQueue.main.async {
                guard let self else { return }
                self.artworkLoading.remove(key)
                if let image {
                    self.artworkCache[key] = image
                    if let current = self.currentItem(), current.artworkURL?.absoluteString == key {
                        self.updateNowPlaying()
                    }
                }
            }
        }
        return nil
    }

    func updateNowPlaying() {
        guard let item = currentItem() else {
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return
        }
        var info = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [:]
        info[MPMediaItemPropertyTitle] = item.title
        info[MPMediaItemPropertyArtist] = item.artist
        info[MPMediaItemPropertyAlbumTitle] = item.album
        info[MPMediaItemPropertyPlaybackDuration] = effectiveDuration()
        info[MPNowPlayingInfoPropertyElapsedPlaybackTime] = currentPosition()
        info[MPNowPlayingInfoPropertyPlaybackRate] = effectivePlaying() ? 1.0 : 0.0
        info[MPNowPlayingInfoPropertyDefaultPlaybackRate] = 1.0
        if let image = artwork(for: item) {
            info[MPMediaItemPropertyArtwork] = MPMediaItemArtwork(boundsSize: image.size) { _ in image }
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    // MARK: - Loading & transport

    private func loadCurrent(autoplay: Bool, position: Double) {
        guard let item = currentItem() else {
            player.replaceCurrentItem(with: nil)
            wantsToPlay = false
            return
        }
        let playerItem = AVPlayerItem(url: item.url)
        player.replaceCurrentItem(with: playerItem)
        let start = max(0, position)
        if start > 0.05 {
            player.seek(
                to: CMTime(seconds: start, preferredTimescale: 600),
                toleranceBefore: .zero,
                toleranceAfter: .zero
            )
        } else {
            player.seek(to: .zero)
        }
        didEnd = false
        wantsToPlay = autoplay
        if autoplay {
            activateSession()
            player.play()
        } else {
            player.pause()
        }
        updateNowPlaying()
    }

    private func advanceTo(index: Int, autoplay: Bool, position: Double, notify: Bool) {
        guard index >= 0, index < items.count else { return }
        currentIndex = index
        let item = items[index]
        requestedId = item.id
        lastNotifiedPlaying = nil
        loadCurrent(autoplay: autoplay, position: position)
        lastNotifiedPlaying = effectivePlaying()
        if notify {
            emitTrack()
        }
    }

    private func handleEnded() {
        if repeatMode == "one" {
            player.seek(to: .zero)
            didEnd = false
            wantsToPlay = true
            activateSession()
            player.play()
            updateNowPlaying()
            return
        }
        let next = currentIndex + 1
        if next < items.count {
            advanceTo(index: next, autoplay: true, position: 0, notify: true)
            return
        }
        if repeatMode == "all", !items.isEmpty {
            advanceTo(index: 0, autoplay: true, position: 0, notify: true)
            return
        }
        wantsToPlay = false
        didEnd = true
        player.pause()
        lastNotifiedPlaying = nil
        emitStateIfChanged(force: true, ended: true)
        updateNowPlaying()
    }

    @discardableResult
    func play() -> [String: Any] {
        if items.isEmpty || currentItem() == nil {
            emitStateIfChanged(force: true)
            return stateToDict()
        }
        if player.currentItem == nil {
            loadCurrent(autoplay: true, position: 0)
        } else {
            if didEnd {
                player.seek(to: .zero)
                didEnd = false
            }
            wantsToPlay = true
            activateSession()
            player.play()
            updateNowPlaying()
        }
        emitStateIfChanged(force: true)
        return stateToDict()
    }

    @discardableResult
    func pause() -> [String: Any] {
        wantsToPlay = false
        player.pause()
        updateNowPlaying()
        emitStateIfChanged(force: true)
        return stateToDict()
    }

    @discardableResult
    func seek(to time: Double) -> [String: Any] {
        guard player.currentItem != nil, currentItem() != nil else { return emptyState() }
        let duration = effectiveDuration()
        var target = max(0, time)
        if duration > 0 {
            target = min(target, max(0, duration - 0.05))
        }
        didEnd = false
        player.seek(
            to: CMTime(seconds: target, preferredTimescale: 600),
            toleranceBefore: .zero,
            toleranceAfter: .zero
        )
        updateNowPlaying()
        return stateToDict()
    }

    func setVolume(_ volume: Float) {
        player.volume = max(0, min(1, volume))
    }

    private func nextFromSystem() {
        guard !items.isEmpty else { return }
        if repeatMode == "one", currentIndex >= 0, currentIndex < items.count {
            seek(to: 0)
            wantsToPlay = true
            activateSession()
            player.play()
            updateNowPlaying()
            return
        }
        let next = currentIndex + 1 < items.count ? currentIndex + 1 : 0
        advanceTo(index: next, autoplay: true, position: 0, notify: true)
    }

    private func previousFromSystem() {
        guard !items.isEmpty else { return }
        if currentPosition() > 3 {
            _ = seek(to: 0)
            return
        }
        if currentIndex > 0 {
            advanceTo(index: currentIndex - 1, autoplay: true, position: 0, notify: true)
        } else if repeatMode == "all" {
            advanceTo(index: items.count - 1, autoplay: true, position: 0, notify: true)
        } else {
            _ = seek(to: 0)
        }
    }

    // MARK: - Bridge API

    func syncQueue(
        rawItems: [JSObject],
        currentIndex requestedIndex: Int,
        repeat: String,
        isPlaying: Bool,
        volume: Double,
        startPosition: Double,
        reload: Bool
    ) -> [String: Any] {
        var parsed: [SonaQueueItem] = []
        parsed.reserveCapacity(rawItems.count)
        for raw in rawItems {
            guard let id = raw["id"] as? String, let src = raw["src"] as? String else {
                parsed.append(SonaQueueItem(
                    id: "invalid-\(parsed.count)",
                    url: URL(string: "about:blank")!,
                    title: "",
                    artist: "",
                    album: "",
                    artworkURL: nil,
                    duration: 0
                ))
                continue
            }
            let artworkRaw = (raw["artwork"] as? String) ?? ""
            let url = resolveURL(src) ?? URL(string: "about:blank")!
            parsed.append(SonaQueueItem(
                id: id,
                url: url,
                title: (raw["title"] as? String) ?? "",
                artist: (raw["artist"] as? String) ?? "",
                album: (raw["album"] as? String) ?? "",
                artworkURL: artworkRaw.isEmpty ? nil : resolveURL(artworkRaw),
                duration: (raw["duration"] as? Double) ?? 0
            ))
        }

        if parsed.isEmpty {
            wantsToPlay = false
            didEnd = false
            player.pause()
            player.replaceCurrentItem(with: nil)
            items = []
            currentIndex = -1
            requestedId = nil
            lastNotifiedPlaying = false
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            return emptyState()
        }

        let newIndex = max(0, min(requestedIndex, parsed.count - 1))
        let newCurrent = parsed[newIndex]
        let oldId = currentItem()?.id
        let changed = oldId != newCurrent.id || player.currentItem == nil || reload

        items = parsed
        currentIndex = newIndex
        repeatMode = repeat
        setVolume(Float(volume))

        if changed {
            requestedId = newCurrent.id
            lastNotifiedPlaying = nil
            loadCurrent(autoplay: isPlaying, position: startPosition)
        } else {
            if isPlaying && !wantsToPlay {
                wantsToPlay = true
                if didEnd {
                    player.seek(to: .zero)
                    didEnd = false
                }
                activateSession()
                player.play()
            } else if !isPlaying && wantsToPlay {
                wantsToPlay = false
                player.pause()
            }
            updateNowPlaying()
        }
        lastNotifiedPlaying = effectivePlaying()
        return stateToDict()
    }

    func stop() -> [String: Any] {
        wantsToPlay = false
        didEnd = false
        player.pause()
        player.replaceCurrentItem(with: nil)
        items = []
        currentIndex = -1
        requestedId = nil
        lastNotifiedPlaying = false
        MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
        return emptyState()
    }

    func getState() -> [String: Any] {
        if items.isEmpty || currentItem() == nil {
            return emptyState()
        }
        return stateToDict()
    }
}

@objc(SonaAudioPlugin)
public class SonaAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SonaAudioPlugin"
    public let jsName = "SonaAudio"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "syncQueue", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "play", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "seek", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVolume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getState", returnType: CAPPluginReturnPromise)
    ]

    private let engine = SonaAudioEngine()
    private var ticker: Timer?

    override public func load() {
        engine.onEvent = { [weak self] name, data in
            DispatchQueue.main.async {
                self?.notifyListeners(name, data: data)
            }
        }
        engine.setupRemoteCommands()
        let timer = Timer(timeInterval: 0.5, repeats: true) { [weak self] _ in
            guard let self, self.engine.hasActiveQueue else { return }
            self.notifyListeners("time", data: self.engine.timePayload())
        }
        RunLoop.main.add(timer, forMode: .common)
        ticker = timer
    }

    deinit {
        ticker?.invalidate()
    }

    @objc func syncQueue(_ call: CAPPluginCall) {
        let rawItems = call.getArray("items")?.compactMap { $0 as? JSObject } ?? []
        let result = engine.syncQueue(
            rawItems: rawItems,
            currentIndex: call.getInt("currentIndex") ?? 0,
            repeat: call.getString("repeat") ?? "off",
            isPlaying: call.getBool("isPlaying") ?? false,
            volume: call.getDouble("volume") ?? 1.0,
            startPosition: call.getDouble("startPosition") ?? 0.0,
            reload: call.getBool("reload") ?? false
        )
        call.resolve(result)
    }

    @objc func play(_ call: CAPPluginCall) {
        call.resolve(engine.play())
    }

    @objc func pause(_ call: CAPPluginCall) {
        call.resolve(engine.pause())
    }

    @objc func seek(_ call: CAPPluginCall) {
        call.resolve(engine.seek(to: call.getDouble("time") ?? 0))
    }

    @objc func setVolume(_ call: CAPPluginCall) {
        engine.setVolume(Float(call.getDouble("volume") ?? 1.0))
        call.resolve()
    }

    @objc func stop(_ call: CAPPluginCall) {
        call.resolve(engine.stop())
    }

    @objc func getState(_ call: CAPPluginCall) {
        call.resolve(engine.getState())
    }
}
