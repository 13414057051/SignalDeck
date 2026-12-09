package com.multiscreen.shared

data class ServerConfig(
    val baseUrl: String,
    val tabletToken: String,
    val deviceId: String = "",
    val deviceToken: String = "",
    val webrtcBase: String = "",
    val rtspBase: String = "",
) {
    val httpBase: String
        get() = baseUrl.trimEnd('/')

    val wsBase: String
        get() = when {
            httpBase.startsWith("https://") -> "wss://${httpBase.removePrefix("https://")}"
            httpBase.startsWith("http://") -> "ws://${httpBase.removePrefix("http://")}"
            else -> "ws://$httpBase"
        }

    fun contentWebSocket(screenId: String, pageToken: String): String =
        "$wsBase/ws/content?screenId=${encodeUrl(screenId)}&token=${encodeUrl(pageToken)}"

    fun deviceWebSocket(appVersion: String): String =
        "$wsBase/ws/device?deviceId=${encodeUrl(deviceId)}&token=${encodeUrl(deviceToken)}&appVersion=${encodeUrl(appVersion)}"

    fun tabletWebSocket(): String =
        "$wsBase/ws/tablet?token=${encodeUrl(tabletToken)}"

    fun webrtcPlayback(streamPath: String): String =
        "${webrtcBase.trimEnd('/')}/$streamPath/whep"

    fun rtspPlayback(streamPath: String): String =
        "${rtspBase.trimEnd('/')}/$streamPath"

    private fun encodeUrl(value: String): String =
        java.net.URLEncoder.encode(value, Charsets.UTF_8)
}
