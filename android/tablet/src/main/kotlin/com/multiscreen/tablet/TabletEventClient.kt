package com.multiscreen.tablet

import android.os.Handler
import android.os.Looper
import com.multiscreen.shared.ServerConfig
import com.multiscreen.shared.TouchEvent
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

class TabletEventClient(
    private val onEvent: (String) -> Unit,
    private val onTouchResult: (delivered: Boolean, transport: String?, action: String?) -> Unit = { _, _, _ -> },
    private val onConnectionChanged: (Boolean) -> Unit = {},
) {
    private val http = OkHttpClient.Builder()
        .pingInterval(5, java.util.concurrent.TimeUnit.SECONDS)
        .build()
    private val json = Json { ignoreUnknownKeys = true }
    private val handler = Handler(Looper.getMainLooper())
    private var socket: WebSocket? = null
    private var lastBaseUrl: String? = null
    private var lastTabletToken: String? = null
    private var reconnectScheduled = false
    private var shouldReconnect = true

    @Volatile
    var connected: Boolean = false
        private set

    fun connect(baseUrl: String, tabletToken: String) {
        lastBaseUrl = baseUrl
        lastTabletToken = tabletToken
        handler.removeCallbacksAndMessages(null)
        reconnectScheduled = false
        shouldReconnect = true
        socket?.close(1000, "replaced")
        socket = null
        connected = false
        openSocket(baseUrl, tabletToken)
    }

    private fun openSocket(baseUrl: String, tabletToken: String) {
        val config = ServerConfig(
            baseUrl = baseUrl,
            tabletToken = tabletToken,
        )
        val request = Request.Builder().url(config.tabletWebSocket()).build()
        val newSocket = http.newWebSocket(
            request,
            object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    if (socket !== webSocket) return
                    connected = true
                    handler.post { onConnectionChanged(true) }
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    if (socket !== webSocket) return
                    val objectValue = runCatching {
                        json.parseToJsonElement(text) as? JsonObject
                    }.getOrNull() ?: return
                    val type = objectValue["type"]?.toString()?.trim('"')
                    if (type == "touch_result") {
                        val delivered = objectValue["delivered"]?.toString()?.toBoolean() ?: false
                        val transport = objectValue["transport"]?.toString()?.trim('"')
                        val action = objectValue["action"]?.toString()?.trim('"')
                        if (action != "move") {
                            handler.post { onTouchResult(delivered, transport, action) }
                        }
                    } else if (type != null && type != "pong") {
                        handler.post { onEvent(type) }
                    }
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    if (socket !== webSocket) return
                    connected = false
                    handler.post {
                        onConnectionChanged(false)
                        scheduleReconnect()
                    }
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    if (socket !== webSocket) return
                    connected = false
                    handler.post {
                        onConnectionChanged(false)
                        scheduleReconnect()
                    }
                }
            },
        )
        socket = newSocket
    }

    fun sendTouch(event: TouchEvent): Boolean {
        val current = socket ?: return false
        if (!connected) return false
        val eventObject = json.encodeToJsonElement(TouchEvent.serializer(), event).jsonObject
        val message = buildJsonObject {
            put("type", "touch")
            eventObject.forEach { (key, value) -> put(key, value) }
        }
        return current.send(message.toString())
    }

    fun disconnect() {
        shouldReconnect = false
        handler.removeCallbacksAndMessages(null)
        reconnectScheduled = false
        socket?.close(1000, "tablet closed")
        socket = null
        connected = false
        onConnectionChanged(false)
    }

    private fun scheduleReconnect() {
        if (!shouldReconnect || reconnectScheduled || lastBaseUrl == null || lastTabletToken == null) {
            return
        }
        reconnectScheduled = true
        handler.postDelayed({
            reconnectScheduled = false
            val baseUrl = lastBaseUrl ?: return@postDelayed
            val token = lastTabletToken ?: return@postDelayed
            openSocket(baseUrl, token)
        }, 2000L)
    }
}
