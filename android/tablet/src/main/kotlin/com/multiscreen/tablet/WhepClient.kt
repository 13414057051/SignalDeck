package com.multiscreen.tablet

import android.content.Context
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.webrtc.DefaultVideoDecoderFactory
import org.webrtc.DefaultVideoEncoderFactory
import org.webrtc.EglBase
import org.webrtc.IceCandidate
import org.webrtc.MediaConstraints
import org.webrtc.MediaStream
import org.webrtc.PeerConnection
import org.webrtc.PeerConnectionFactory
import org.webrtc.RtpReceiver
import org.webrtc.SdpObserver
import org.webrtc.SessionDescription
import org.webrtc.VideoTrack
import java.util.concurrent.atomic.AtomicBoolean

internal class WhepClient(
    context: Context,
    eglBase: EglBase,
    private val onTrack: (VideoTrack) -> Unit,
    private val onStatus: (String) -> Unit,
) {
    private val http = OkHttpClient()
    private val sdpType = "application/sdp".toMediaType()
    private val factory: PeerConnectionFactory
    private var peerConnection: PeerConnection? = null
    private val posted = AtomicBoolean(false)

    init {
        PeerConnectionFactory.initialize(
            PeerConnectionFactory.InitializationOptions.builder(context)
                .createInitializationOptions(),
        )
        factory = PeerConnectionFactory.builder()
            .setVideoDecoderFactory(DefaultVideoDecoderFactory(eglBase.eglBaseContext))
            .setVideoEncoderFactory(DefaultVideoEncoderFactory(eglBase.eglBaseContext, true, true))
            .createPeerConnectionFactory()
    }

    fun connect(url: String) {
        closePeer()
        posted.set(false)
        val config = PeerConnection.RTCConfiguration(emptyList()).apply {
            sdpSemantics = PeerConnection.SdpSemantics.UNIFIED_PLAN
        }
        val pc = factory.createPeerConnection(
            config,
            object : PeerConnection.Observer {
                override fun onSignalingChange(state: PeerConnection.SignalingState?) = Unit
                override fun onIceConnectionChange(state: PeerConnection.IceConnectionState?) {
                    onStatus("ICE: $state")
                }
                override fun onIceConnectionReceivingChange(receiving: Boolean) = Unit
                override fun onIceGatheringChange(state: PeerConnection.IceGatheringState?) {
                    if (state == PeerConnection.IceGatheringState.COMPLETE) {
                        peerConnection?.let { postLocalOffer(url, it) }
                    }
                }
                override fun onIceCandidate(candidate: IceCandidate?) = Unit
                override fun onIceCandidatesRemoved(candidates: Array<out IceCandidate>?) = Unit
                override fun onAddStream(stream: MediaStream?) = Unit
                override fun onRemoveStream(stream: MediaStream?) = Unit
                override fun onDataChannel(channel: org.webrtc.DataChannel?) = Unit
                override fun onRenegotiationNeeded() = Unit
                override fun onAddTrack(receiver: RtpReceiver?, streams: Array<out MediaStream>?) {
                    val videoTrack = receiver?.track() as? VideoTrack ?: return
                    onStatus("视频轨道已到达")
                    onTrack(videoTrack)
                }
            },
        )
        peerConnection = pc
        if (pc == null) {
            onStatus("PeerConnection 创建失败")
            return
        }

        val constraints = MediaConstraints().apply {
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveVideo", "true"))
            mandatory.add(MediaConstraints.KeyValuePair("OfferToReceiveAudio", "false"))
        }
        pc.createOffer(
            object : SdpObserver {
                override fun onCreateSuccess(description: SessionDescription?) {
                    if (description == null) return
                    pc.setLocalDescription(
                        object : SdpObserver {
                            override fun onSetSuccess() = Unit
                            override fun onSetFailure(error: String?) {
                                onStatus("setLocalDescription 失败: $error")
                            }
                            override fun onCreateSuccess(description: SessionDescription?) = Unit
                            override fun onCreateFailure(error: String?) = Unit
                        },
                        description,
                    )
                }

                override fun onSetSuccess() = Unit
                override fun onSetFailure(error: String?) {
                    onStatus("createOffer 失败: $error")
                }
                override fun onCreateFailure(error: String?) {
                    onStatus("createOffer 失败: $error")
                }
            },
            constraints,
        )
    }

    private fun postLocalOffer(url: String, pc: PeerConnection) {
        if (!posted.compareAndSet(false, true)) return
        val offer = pc.localDescription ?: return
        onStatus("发送 WHEP Offer")
        Thread {
            try {
                val request = Request.Builder()
                    .url(url)
                    .post(offer.description.toRequestBody(sdpType))
                    .header("Content-Type", "application/sdp")
                    .build()
                http.newCall(request).execute().use { response ->
                    val answer = response.body?.string().orEmpty()
                    if (!response.isSuccessful || answer.isBlank()) {
                        onStatus("WHEP ${response.code}: ${answer.take(160)}")
                        return@use
                    }
                    pc.setRemoteDescription(
                        object : SdpObserver {
                            override fun onSetSuccess() {
                                onStatus("WHEP Answer 已应用，等待视频")
                            }
                            override fun onSetFailure(error: String?) {
                                onStatus("setRemoteDescription 失败: $error")
                            }
                            override fun onCreateSuccess(description: SessionDescription?) = Unit
                            override fun onCreateFailure(error: String?) = Unit
                        },
                        SessionDescription(SessionDescription.Type.ANSWER, answer),
                    )
                }
            } catch (error: Exception) {
                onStatus("WHEP 请求失败: ${error.message}")
            }
        }.start()
    }

    fun close() {
        closePeer()
        factory.dispose()
    }

    private fun closePeer() {
        peerConnection?.close()
        peerConnection?.dispose()
        peerConnection = null
    }
}
