package br.com.objetiva.spektr.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.util.DisplayMetrics
import android.view.WindowManager
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString.Companion.toByteString
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

class ScreenCaptureService : Service() {

    companion object {
        const val ACTION_START = "br.com.objetiva.spektr.mobile.START_CAPTURE"
        const val ACTION_STOP = "br.com.objetiva.spektr.mobile.STOP_CAPTURE"
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_DATA = "data"
        private const val CHANNEL_ID = "spektr_remote_channel"
        private const val NOTIF_ID = 25062

        @Volatile
        var isRunning: Boolean = false
            private set
    }

    private var mediaProjection: MediaProjection? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var imageReader: ImageReader? = null
    private var captureThread: HandlerThread? = null
    private var captureHandler: Handler? = null
    private var webSocket: WebSocket? = null
    private val streamingActive = AtomicBoolean(false)
    private val destroyed = AtomicBoolean(false)
    private var lastFrameMs: Long = 0L

    private val httpClient = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopEverything()
            stopSelf()
            return START_NOT_STICKY
        }

        startForegroundCompat()
        isRunning = true
        destroyed.set(false)

        val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, 0) ?: 0
        @Suppress("DEPRECATION")
        val dataIntent: Intent? = intent?.getParcelableExtra(EXTRA_DATA)

        if (resultCode != 0 && dataIntent != null) {
            startProjection(resultCode, dataIntent)
        }
        connectWebSocket()
        return START_STICKY
    }

    private fun startForegroundCompat() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                CHANNEL_ID,
                "Spektr RMM Controle Remoto",
                NotificationManager.IMPORTANCE_LOW
            )
            nm.createNotificationChannel(ch)
        }
        val notif = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
                .setContentTitle("Spektr RMM — Suporte Ativo")
                .setContentText("Pronto para sessão remota autorizada pelo TI.")
                .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
                .setOngoing(true)
                .build()
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
                .setContentTitle("Spektr RMM — Suporte Ativo")
                .setContentText("Pronto para sessão remota autorizada pelo TI.")
                .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
                .setOngoing(true)
                .build()
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        } else {
            startForeground(NOTIF_ID, notif)
        }
    }

    private fun startProjection(resultCode: Int, data: Intent) {
        val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
        val mp = mpm.getMediaProjection(resultCode, data) ?: return
        mediaProjection = mp

        val wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val dm = DisplayMetrics()
        @Suppress("DEPRECATION")
        wm.defaultDisplay.getRealMetrics(dm)

        val maxW = 720
        val scale = if (dm.widthPixels > maxW) maxW.toFloat() / dm.widthPixels.toFloat() else 1f
        val capW = ((dm.widthPixels * scale).toInt() / 2) * 2
        val capH = ((dm.heightPixels * scale).toInt() / 2) * 2
        val density = (dm.densityDpi * scale).toInt().coerceAtLeast(120)

        val ht = HandlerThread("SpektrScreenCapture").apply { start() }
        captureThread = ht
        val handler = Handler(ht.looper)
        captureHandler = handler

        val reader = ImageReader.newInstance(capW, capH, PixelFormat.RGBA_8888, 2)
        imageReader = reader
        reader.setOnImageAvailableListener({ r ->
            val img = r.acquireLatestImage() ?: return@setOnImageAvailableListener
            try {
                if (!streamingActive.get()) return@setOnImageAvailableListener
                val now = System.currentTimeMillis()
                if (now - lastFrameMs < 75L) return@setOnImageAvailableListener // ~13 FPS suave
                lastFrameMs = now

                val plane = img.planes[0]
                val buffer = plane.buffer
                val pixelStride = plane.pixelStride
                val rowStride = plane.rowStride
                val rowPadding = rowStride - pixelStride * capW

                val rawBmp = Bitmap.createBitmap(
                    capW + rowPadding / pixelStride,
                    capH,
                    Bitmap.Config.ARGB_8888
                )
                rawBmp.copyPixelsFromBuffer(buffer)
                val finalBmp = if (rowPadding > 0) {
                    Bitmap.createBitmap(rawBmp, 0, 0, capW, capH).also { rawBmp.recycle() }
                } else {
                    rawBmp
                }

                val baos = ByteArrayOutputStream()
                finalBmp.compress(Bitmap.CompressFormat.JPEG, 68, baos)
                finalBmp.recycle()
                val jpegBytes = baos.toByteArray()
                webSocket?.send(jpegBytes.toByteString(0, jpegBytes.size))
            } catch (_: Throwable) {
            } finally {
                img.close()
            }
        }, handler)

        virtualDisplay = mp.createVirtualDisplay(
            "SpektrRemoteDisplay",
            capW,
            capH,
            density,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            reader.surface,
            null,
            handler
        )
    }

    private fun connectWebSocket() {
        val prefs = getSharedPreferences(MobileTelemetryClient.PREFS, MODE_PRIVATE)
        val token = prefs.getString("device_token", "") ?: ""
        val apiBase = prefs.getString("api_base", MobileTelemetryClient.DEFAULT_API)
            ?: MobileTelemetryClient.DEFAULT_API
        if (token.isBlank()) return

        val wsBase = apiBase.replaceFirst("https://", "wss://").replaceFirst("http://", "ws://").trimEnd('/')
        val req = Request.Builder()
            .url("$wsBase/ws/mobile-agent?token=$token")
            .build()

        webSocket?.cancel()
        webSocket = httpClient.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(ws: WebSocket, response: Response) {
                val capReady = mediaProjection != null
                val accReady = SpektrAccessibilityService.instance != null
                val hello = JSONObject()
                    .put("type", "mobile_hello")
                    .put("screen_ready", capReady)
                    .put("control_ready", accReady)
                ws.send(hello.toString())
            }

            override fun onMessage(ws: WebSocket, text: String) {
                handleRemoteCommand(text)
            }

            override fun onClosed(ws: WebSocket, code: Int, reason: String) {
                streamingActive.set(false)
                scheduleReconnect()
            }

            override fun onFailure(ws: WebSocket, t: Throwable, response: Response?) {
                streamingActive.set(false)
                scheduleReconnect()
            }
        })
    }

    private fun scheduleReconnect() {
        if (destroyed.get()) return
        captureHandler?.postDelayed({
            if (!destroyed.get()) connectWebSocket()
        }, 5000L)
    }

    private fun handleRemoteCommand(raw: String) {
        try {
            val j = JSONObject(raw)
            when (j.optString("type")) {
                "start_remote" -> {
                    streamingActive.set(true)
                    lastFrameMs = 0L
                }
                "stop_remote" -> {
                    streamingActive.set(false)
                }
                "tap" -> {
                    SpektrAccessibilityService.instance?.performTap(
                        j.optDouble("x", 0.5).toFloat(),
                        j.optDouble("y", 0.5).toFloat(),
                        55L
                    )
                }
                "long_press" -> {
                    SpektrAccessibilityService.instance?.performTap(
                        j.optDouble("x", 0.5).toFloat(),
                        j.optDouble("y", 0.5).toFloat(),
                        650L
                    )
                }
                "swipe" -> {
                    SpektrAccessibilityService.instance?.performSwipe(
                        j.optDouble("x1", 0.5).toFloat(),
                        j.optDouble("y1", 0.7).toFloat(),
                        j.optDouble("x2", 0.5).toFloat(),
                        j.optDouble("y2", 0.3).toFloat(),
                        j.optLong("duration_ms", 220L)
                    )
                }
                "action" -> {
                    SpektrAccessibilityService.instance?.performNavAction(j.optString("name"))
                }
                "text" -> {
                    SpektrAccessibilityService.instance?.injectText(j.optString("value"))
                }
            }
        } catch (_: Throwable) {}
    }

    private fun stopEverything() {
        destroyed.set(true)
        isRunning = false
        streamingActive.set(false)
        webSocket?.close(1000, "stopped")
        webSocket = null
        virtualDisplay?.release()
        virtualDisplay = null
        imageReader?.close()
        imageReader = null
        mediaProjection?.stop()
        mediaProjection = null
        captureThread?.quitSafely()
        captureThread = null
    }

    override fun onDestroy() {
        stopEverything()
        super.onDestroy()
    }
}
