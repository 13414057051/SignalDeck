package com.multiscreen.tv

import android.os.Handler
import android.os.Looper
import com.multiscreen.shared.DeviceCommandEnvelope
import com.multiscreen.shared.ServerConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

class TvControlClient(
    private val onConnectionChanged: (Boolean) -> Unit,
    private val onPlay: (url: String, screenId: String, commandId: String?) -> Unit,
    private val onOpenPage: (url: String) -> Unit,
    private val onMessage: (String) -> Unit,
) {
    private val json = Json { ignoreUnknownKeys = true }
    private val handler = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(Dispatchers.IO)
    private val http = OkHttpClient.Builder()
        .pingInterval(15, java.util.concurrent.TimeUnit.SECONDS)
        .build()
    private var socket: WebSocket? = null
    private var heartbeatJob: Job? = null
    private var reconnectJob: Job? = null
    private var manualClose = false
    private var lastConfig: Triple<String, String, String>? = null

    fun connect(baseUrl: String, deviceId: String, deviceToken: String) {
        manualClose = false
        lastConfig = Triple(baseUrl, deviceId, deviceToken)
        openSocket(baseUrl, deviceId, deviceToken)
    }

    private fun openSocket(baseUrl: String, deviceId: String, deviceToken: String) {
        reconnectJob?.cancel()
        heartbeatJob?.cancel()
        socket?.close(1000, "reconnect")
        socket = null
        val config = ServerConfig(
            baseUrl = baseUrl,
            tabletToken = "",
            deviceId = deviceId,
            deviceToken = deviceToken,
        )
        val url = config.deviceWebSocket(APP_VERSION)
        val request = Request.Builder().url(url).build()
        socket = http.newWebSocket(
            request,
            object : WebSocketListener() {
                override fun onOpen(webSocket: WebSocket, response: Response) {
                    handler.post { onConnectionChanged(true) }
                    startHeartbeat(webSocket)
                }

                override fun onMessage(webSocket: WebSocket, text: String) {
                    handleMessage(webSocket, text)
                }

                override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                    if (socket !== webSocket) return
                    handler.post { onConnectionChanged(false) }
                    scheduleReconnect()
                }

                override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                    if (socket !== webSocket) return
                    android.util.Log.w("TvControl", "websocket failure: ${t.message}", t)
                    handler.post {
                        onConnectionChanged(false)
                        onMessage("连接中断，正在重连…")
                    }
                    scheduleReconnect()
                }
            },
        )
    }

    private fun scheduleReconnect() {
        if (manualClose) return
        val config = lastConfig ?: return
        reconnectJob?.cancel()
        reconnectJob = scope.launch {
            delay(3000)
            if (!manualClose) {
                openSocket(config.first, config.second, config.third)
            }
        }
    }

    fun disconnect() {
        manualClose = true
        reconnectJob?.cancel()
        reconnectJob = null
        heartbeatJob?.cancel()
        heartbeatJob = null
        socket?.close(1000, "client closed")
        socket = null
        onConnectionChanged(false)
    }

    fun reportCommandResult(commandId: String?, success: Boolean) {
        if (commandId == null) return
        socket?.send(
            """{"type":"command_result","commandId":"$commandId","success":$success}""",
        )
    }

    fun reportStatus(screenId: String?, playing: Boolean) {
        val id = screenId ?: return
        socket?.send(
            """{"type":"status","screenId":"$id","playing":$playing}""",
        )
    }

    private fun startHeartbeat(webSocket: WebSocket) {
        heartbeatJob?.cancel()
        heartbeatJob = scope.launch {
            while (isActive && socket != null) {
                webSocket.send("""{"type":"heartbeat","appVersion":"$APP_VERSION"}""")
                delay(10_000)
            }
        }
    }

    private fun handleMessage(webSocket: WebSocket, text: String) {
        val envelope = runCatching {
            json.decodeFromString<DeviceCommandEnvelope>(text)
        }.getOrNull()

        if (envelope?.type == "command") {
            val command = envelope.command
            val commandUrl = command?.url
            val commandType = command?.type
            if (commandType == "play" && commandUrl != null) {
                handler.post {
                    onPlay(commandUrl, command?.screenId ?: "", envelope.commandId)
                }
            } else if (commandType == "open_page" && commandUrl != null) {
                handler.post { onOpenPage(commandUrl) }
            } else {
                handler.post { onMessage("收到指令: ${commandType ?: "unknown"}") }
            }
        }
    }

    companion object {
        const val APP_VERSION = "0.1.0"
    }
}
