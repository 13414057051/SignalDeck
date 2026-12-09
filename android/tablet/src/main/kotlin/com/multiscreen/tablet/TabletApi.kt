package com.multiscreen.tablet

import com.multiscreen.shared.PlayRequest
import com.multiscreen.shared.TabletBootstrapDto
import com.multiscreen.shared.TouchEvent
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

class TabletApi(
    baseUrl: String,
    private val tabletToken: String,
) {
    private val httpBase = baseUrl.trimEnd('/')
    private val client = OkHttpClient()
    private val json = Json { ignoreUnknownKeys = true }
    private val jsonBody = "application/json; charset=utf-8".toMediaType()

    suspend fun bootstrap(): TabletBootstrapDto = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url("$httpBase/api/tablet/bootstrap")
            .header("X-Tablet-Token", tabletToken)
            .get()
            .build()

        client.newCall(request).execute().use { response ->
            val body = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                throw IllegalStateException("bootstrap ${response.code}: $body")
            }
            json.decodeFromString<TabletBootstrapDto>(body)
        }
    }

    suspend fun touch(event: TouchEvent): Boolean = withContext(Dispatchers.IO) {
        val body = json.encodeToString(TouchEvent.serializer(), event)
        val request = Request.Builder()
            .url("$httpBase/api/tablet/touch")
            .header("X-Tablet-Token", tabletToken)
            .post(body.toRequestBody(jsonBody))
            .build()
        client.newCall(request).execute().use { response ->
            val responseBody = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                throw IllegalStateException("touch ${response.code}: $responseBody")
            }
            json.parseToJsonElement(responseBody)
                .let { it as? kotlinx.serialization.json.JsonObject }
                ?.get("delivered")
                ?.toString()
                ?.toBoolean() ?: false
        }
    }

    suspend fun play(deviceId: String, screenId: String): Boolean = withContext(Dispatchers.IO) {
        val body = json.encodeToString(
            PlayRequest.serializer(),
            PlayRequest(screenId = screenId),
        )
        val request = Request.Builder()
            .url("$httpBase/api/tablet/devices/$deviceId/play")
            .header("X-Tablet-Token", tabletToken)
            .post(body.toRequestBody(jsonBody))
            .build()
        client.newCall(request).execute().use { response ->
            val responseBody = response.body?.string().orEmpty()
            if (!response.isSuccessful) {
                throw IllegalStateException("play ${response.code}: $responseBody")
            }
            json.parseToJsonElement(responseBody)
                .let { it as? kotlinx.serialization.json.JsonObject }
                ?.get("delivered")
                ?.toString()
                ?.toBoolean() ?: false
        }
    }
}
