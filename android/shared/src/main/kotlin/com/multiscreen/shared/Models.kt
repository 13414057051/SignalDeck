package com.multiscreen.shared

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class ScreenDto(
    val id: String,
    val name: String,
    val streamPath: String,
    val status: String = "unknown",
    val sortOrder: Int = 0,
)

@Serializable
data class DeviceDto(
    val id: String,
    val name: String,
    val groupName: String = "",
    val status: String = "offline",
    val currentScreenId: String? = null,
    val currentScreenName: String? = null,
    val lastSeenAt: String? = null,
)

@Serializable
data class TabletBootstrapDto(
    val screens: List<ScreenDto>,
    val devices: List<DeviceDto>,
    val config: Map<String, String> = emptyMap(),
)

@Serializable
data class TouchEvent(
    val screenId: String,
    val eventId: String,
    val action: String,
    val x: Double,
    val y: Double,
    val pointerId: Int = 0,
    val button: String = "left",
    val wheelDelta: Double? = null,
    val timestamp: Long = System.currentTimeMillis(),
)

@Serializable
data class PlayRequest(
    val screenId: String,
)

@Serializable
data class PlayResult(
    val commandId: String,
    val delivered: Boolean,
    val payload: PlayPayload,
)

@Serializable
data class PlayPayload(
    val type: String = "play",
    val screenId: String,
    val streamPath: String,
    val url: String,
)

@Serializable
data class DeviceCommandEnvelope(
    val type: String,
    val commandId: String? = null,
    val command: DeviceCommand? = null,
)

@Serializable
data class DeviceCommand(
    val type: String,
    val screenId: String? = null,
    val streamPath: String? = null,
    val url: String? = null,
)

@Serializable
data class ApiError(
    val error: String? = null,
    val message: String? = null,
)

@Serializable
data class LoginRequest(
    val username: String,
    val password: String,
)

@Serializable
data class LoginResponse(
    @SerialName("token") val token: String,
)
