package com.argonite14.sona.audio

import android.content.ComponentName
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.common.util.concurrent.ListenableFuture
import java.io.File
import java.util.concurrent.Executor

/**
 * Capacitor bridge to [SonaPlaybackService].
 *
 * The WebView stays the source of truth for the queue, shuffle and repeat
 * semantics; [syncQueue] mirrors the JS player state onto the native
 * Media3 playlist, and the native side reports back when playback moves on
 * its own (the track ended while the screen was locked, or the lock-screen
 * next / previous button was pressed).
 */
@CapacitorPlugin(name = "SonaAudio")
class SonaAudioPlugin : Plugin() {

    private var controller: MediaController? = null
    private var controllerFuture: ListenableFuture<MediaController>? = null
    private val pending = mutableListOf<(MediaController?) -> Unit>()
    private val handler = Handler(Looper.getMainLooper())
    private var tickerRunning = false
    private var requestedId: String? = null
    private var lastNotifiedPlaying: Boolean? = null

    private val ticker = object : Runnable {
        override fun run() {
            val c = controller
            // Only stream position ticks while something is actually playing:
            // paused/stopped ticks would wake the WebView for no visible change.
            if (c != null && hasListeners("time") && effectivePlaying(c)) {
                notifyListeners("time", timeToJs(c))
            }
            if (tickerRunning) handler.postDelayed(this, 500L)
        }
    }

    private val playerListener = object : Player.Listener {
        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            notifyStateIfChanged()
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            notifyStateIfChanged()
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            val c = controller ?: return
            if (playbackState == Player.STATE_ENDED) {
                lastNotifiedPlaying = false
                notifyListeners(
                    "state",
                    JSObject()
                        .put("isPlaying", false)
                        .put("ended", true)
                        .put("position", 0.0)
                        .put("currentId", c.currentMediaItem?.mediaId)
                )
            } else {
                notifyStateIfChanged()
            }
        }

        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            val c = controller ?: return
            val id = mediaItem?.mediaId ?: return
            // Loads requested by the WebView are not news to the WebView.
            if (id == requestedId) return
            requestedId = id
            lastNotifiedPlaying = null
            notifyListeners("track", stateToJs(c))
            notifyStateIfChanged()
        }

        override fun onPlayerError(error: PlaybackException) {
            notifyListeners("error", JSObject().put("message", error.message ?: "Playback failed"))
        }
    }

    override fun load() {
        handler.post { withController { } }
    }

    override fun handleOnDestroy() {
        tickerRunning = false
        handler.removeCallbacks(ticker)
        handler.removeCallbacksAndMessages(null)
        pending.clear()
        controller?.removeListener(playerListener)
        controller?.release()
        controller = null
        controllerFuture = null
        super.handleOnDestroy()
    }

    private fun withController(block: (MediaController?) -> Unit) {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            handler.post { withController(block) }
            return
        }
        val existing = controller
        if (existing != null) {
            block(existing)
            return
        }
        pending.add(block)
        if (controllerFuture != null) return

        val token = SessionToken(context, ComponentName(context, SonaPlaybackService::class.java))
        val future = MediaController.Builder(context, token).buildAsync()
        controllerFuture = future
        future.addListener(
            {
                val c = try {
                    future.get()
                } catch (e: Exception) {
                    null
                }
                controller = c
                if (c != null) {
                    c.addListener(playerListener)
                    requestedId = c.currentMediaItem?.mediaId
                    lastNotifiedPlaying = effectivePlaying(c)
                    if (!tickerRunning) {
                        tickerRunning = true
                        handler.postDelayed(ticker, 500L)
                    }
                } else {
                    controllerFuture = null
                }
                val blocks = pending.toList()
                pending.clear()
                for (b in blocks) {
                    try {
                        b(c)
                    } catch (e: Exception) {
                        e.printStackTrace()
                    }
                }
            },
            Executor { command -> handler.post(command) }
        )
    }

    private fun effectivePlaying(c: MediaController): Boolean =
        c.playWhenReady && c.playbackState != Player.STATE_ENDED && c.playbackState != Player.STATE_IDLE

    private fun stateToJs(c: MediaController): JSObject {
        val durationMs = c.duration
        val duration =
            if (durationMs > 0 && durationMs != C.TIME_UNSET) durationMs / 1000.0 else 0.0
        return JSObject()
            .put("currentId", c.currentMediaItem?.mediaId)
            .put("currentIndex", c.currentMediaItemIndex)
            .put("position", c.currentPosition.coerceAtLeast(0L) / 1000.0)
            .put("duration", duration)
            .put("buffered", c.bufferedPosition.coerceAtLeast(0L) / 1000.0)
            .put("isPlaying", effectivePlaying(c))
            .put("ended", c.playbackState == Player.STATE_ENDED)
    }

    private fun timeToJs(c: MediaController): JSObject {
        val durationMs = c.duration
        val duration =
            if (durationMs > 0 && durationMs != C.TIME_UNSET) durationMs / 1000.0 else 0.0
        return JSObject()
            .put("position", c.currentPosition.coerceAtLeast(0L) / 1000.0)
            .put("duration", duration)
            .put("buffered", c.bufferedPosition.coerceAtLeast(0L) / 1000.0)
    }

    private fun emptyState(): JSObject = JSObject()
        .put("currentId", null)
        .put("currentIndex", -1)
        .put("position", 0.0)
        .put("duration", 0.0)
        .put("buffered", 0.0)
        .put("isPlaying", false)
        .put("ended", false)

    private fun notifyStateIfChanged() {
        val c = controller ?: return
        val playing = effectivePlaying(c)
        if (playing == lastNotifiedPlaying) return
        lastNotifiedPlaying = playing
        notifyListeners(
            "state",
            JSObject()
                .put("isPlaying", playing)
                .put("ended", c.playbackState == Player.STATE_ENDED)
                .put("position", c.currentPosition.coerceAtLeast(0L) / 1000.0)
                .put("currentId", c.currentMediaItem?.mediaId)
                .put("currentIndex", c.currentMediaItemIndex)
        )
    }

    /**
     * Resolves the source strings produced by `src/lib/nativeSource.ts`:
     * - `sona-cache:<relative>` files materialised in the app cache directory
     * - `/demo/<file>` bundled web assets (copied to `assets/public/` by Capacitor)
     * - regular http(s) / file / content URIs
     */
    private fun resolveUri(src: String): Uri {
        return when {
            src.startsWith("sona-cache:") ->
                Uri.fromFile(File(context.cacheDir, src.removePrefix("sona-cache:")))
            src.startsWith("/demo/") -> Uri.parse("asset:///public$src")
            else -> Uri.parse(src)
        }
    }

    private fun buildMediaItems(array: JSArray): Pair<List<MediaItem>, List<String>> {
        val items = mutableListOf<MediaItem>()
        val ids = mutableListOf<String>()
        for (i in 0 until array.length()) {
            val obj = array.optJSONObject(i) ?: continue
            val id = obj.optString("id")
            val src = obj.optString("src")
            if (id.isEmpty() || src.isEmpty()) continue
            val metadata = MediaMetadata.Builder()
                .setTitle(obj.optString("title"))
                .setArtist(obj.optString("artist"))
                .setAlbumTitle(obj.optString("album"))
            val artwork = if (obj.has("artwork") && !obj.isNull("artwork")) obj.optString("artwork") else ""
            if (artwork.isNotEmpty()) {
                metadata.setArtworkUri(resolveUri(artwork))
            }
            items.add(
                MediaItem.Builder()
                    .setMediaId(id)
                    .setUri(resolveUri(src))
                    .setMediaMetadata(metadata.build())
                    .build()
            )
            ids.add(id)
        }
        return Pair(items, ids)
    }

    @PluginMethod
    fun syncQueue(call: PluginCall) {
        val array = call.getArray("items") ?: JSArray()
        val currentIndexArg = call.getInt("currentIndex") ?: 0
        val repeat = call.getString("repeat") ?: "off"
        val isPlaying = call.getBoolean("isPlaying") ?: false
        val volume = (call.getDouble("volume") ?: 1.0).toFloat()
        val startPosition = call.getDouble("startPosition") ?: 0.0
        val reload = call.getBoolean("reload") ?: false

        withController { c ->
            if (c == null) {
                call.reject("The playback service is not available.")
                return@withController
            }
            try {
                val (items, ids) = buildMediaItems(array)
                if (items.isEmpty()) {
                    requestedId = null
                    c.pause()
                    c.clearMediaItems()
                    call.resolve(emptyState())
                    return@withController
                }
                val index = currentIndexArg.coerceIn(0, items.size - 1)
                val currentId = ids[index]
                val existingIds = (0 until c.mediaItemCount).map { c.getMediaItemAt(it).mediaId }
                val sameList = existingIds == ids
                val nativeCurrentId = c.currentMediaItem?.mediaId
                val nativeIndex = c.currentMediaItemIndex
                val startMs = (startPosition.coerceAtLeast(0.0) * 1000).toLong()

                if (reload || nativeCurrentId != currentId) {
                    requestedId = currentId
                    lastNotifiedPlaying = null
                    c.setMediaItems(items, index, startMs)
                } else if (!sameList) {
                    val prefixMatches =
                        nativeIndex == index && existingIds.take(index + 1) == ids.take(index + 1)
                    if (prefixMatches) {
                        // Keep the current track untouched and only swap what
                        // comes after it (queue edits, lookahead growing).
                        val tail = if (index + 1 < items.size) items.subList(index + 1, items.size) else emptyList()
                        c.replaceMediaItems(index + 1, c.mediaItemCount, tail)
                    } else {
                        // The queue changed around the current track; rebuild
                        // the playlist but stay at the same playback position.
                        requestedId = currentId
                        lastNotifiedPlaying = null
                        c.setMediaItems(items, index, c.currentPosition.coerceAtLeast(0L))
                    }
                }

                c.repeatMode = when (repeat) {
                    "one" -> Player.REPEAT_MODE_ONE
                    "all" -> Player.REPEAT_MODE_ALL
                    else -> Player.REPEAT_MODE_OFF
                }
                c.volume = volume.coerceIn(0f, 1f)
                if (isPlaying) {
                    if (c.playbackState == Player.STATE_ENDED) c.seekToDefaultPosition(index)
                    c.play()
                } else {
                    c.pause()
                }
                call.resolve(stateToJs(c))
            } catch (e: Exception) {
                call.reject(e.message ?: "Could not update the queue.", e)
            }
        }
    }

    @PluginMethod
    fun play(call: PluginCall) {
        withController { c ->
            if (c == null) {
                call.reject("The playback service is not available.")
                return@withController
            }
            if (c.playbackState == Player.STATE_ENDED) c.seekToDefaultPosition(c.currentMediaItemIndex)
            c.play()
            call.resolve(stateToJs(c))
        }
    }

    @PluginMethod
    fun pause(call: PluginCall) {
        withController { c ->
            if (c == null) {
                call.reject("The playback service is not available.")
                return@withController
            }
            c.pause()
            call.resolve(stateToJs(c))
        }
    }

    @PluginMethod
    fun seek(call: PluginCall) {
        val time = call.getDouble("time") ?: 0.0
        withController { c ->
            if (c == null) {
                call.reject("The playback service is not available.")
                return@withController
            }
            c.seekTo((time.coerceAtLeast(0.0) * 1000).toLong())
            call.resolve(stateToJs(c))
        }
    }

    @PluginMethod
    fun setVolume(call: PluginCall) {
        val volume = (call.getDouble("volume") ?: 1.0).toFloat()
        withController { c ->
            c?.volume = volume.coerceIn(0f, 1f)
            call.resolve()
        }
    }

    @PluginMethod
    fun stop(call: PluginCall) {
        withController { c ->
            requestedId = null
            if (c != null) {
                c.pause()
                c.clearMediaItems()
            }
            call.resolve(emptyState())
        }
    }

    @PluginMethod
    fun getState(call: PluginCall) {
        withController { c ->
            call.resolve(if (c == null) emptyState() else stateToJs(c))
        }
    }
}
