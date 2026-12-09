package com.multiscreen.tv

import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.rtsp.RtspMediaSource
import androidx.media3.ui.PlayerView

private data class PendingPlay(
    val url: String,
    val screenId: String,
    val commandId: String?,
)

@androidx.annotation.OptIn(UnstableApi::class)
class MainActivity : ComponentActivity() {
    private lateinit var player: ExoPlayer

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(100, 300, 50, 100)
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()
        player = ExoPlayer.Builder(this)
            .setLoadControl(loadControl)
            .build()
            .apply {
                playWhenReady = false
            }
        enableEdgeToEdge()
        setContent {
            TvTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    TvPlayerScreen(player)
                }
            }
        }
    }

    override fun onDestroy() {
        player.release()
        super.onDestroy()
    }
}

@Composable
private fun TvTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Color(0xFFF5A524),
            background = Color.Black,
            surface = Color(0xFF0E1216),
        ),
        content = content,
    )
}

@androidx.annotation.OptIn(UnstableApi::class)
@Composable
private fun TvPlayerScreen(player: ExoPlayer) {
    val context = LocalContext.current
    val launchActivity = context as? android.app.Activity
    val prefs = remember {
        context.getSharedPreferences(
            "msc_device_connection",
            android.content.Context.MODE_PRIVATE,
        )
    }
    var serverUrl by rememberSaveable {
        mutableStateOf(
            launchActivity?.intent?.getStringExtra("serverUrl")
                ?: prefs.getString("serverUrl", "http://127.0.0.1:8080")
                ?: "http://127.0.0.1:8080",
        )
    }
    val defaultDeviceId = context.getString(R.string.default_device_id)
    val defaultDeviceToken = context.getString(R.string.default_device_token)
    var deviceId by rememberSaveable {
        mutableStateOf(
            launchActivity?.intent?.getStringExtra("deviceId")
                ?: prefs.getString("deviceId", defaultDeviceId)
                ?: defaultDeviceId,
        )
    }
    var deviceToken by rememberSaveable {
        mutableStateOf(
            launchActivity?.intent?.getStringExtra("deviceToken")
                ?: prefs.getString("deviceToken", defaultDeviceToken)
                ?: defaultDeviceToken,
        )
    }
    var status by remember { mutableStateOf("播放器已就绪，等待控制服务指令") }
    var connected by remember { mutableStateOf(false) }
    var currentScreenId by remember { mutableStateOf<String?>(null) }
    var streamUrl by remember { mutableStateOf("") }
    var playing by remember { mutableStateOf(false) }
    var pendingPlay by remember { mutableStateOf<PendingPlay?>(null) }
    var connectTick by remember { mutableStateOf(0) }
    var showSettings by remember { mutableStateOf(false) }

    val control = remember {
        TvControlClient(
            onConnectionChanged = { online ->
                connected = online
                if (online) {
                    if (status.startsWith("连接中断") || status.startsWith("连接失败")) {
                        status = "已连接控制服务"
                    }
                } else {
                    status = "连接中断，正在重连…"
                }
            },
            onPlay = { url, screenId, commandId ->
                pendingPlay = PendingPlay(url, screenId, commandId)
            },
            onOpenPage = { url -> status = "收到页面指令: $url" },
            onMessage = { message -> status = message },
        )
    }

    DisposableEffect(player) {
        val listener = object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                Log.d("TvPlayer", "state=$playbackState")
                status = when (playbackState) {
                    Player.STATE_BUFFERING -> "缓冲中…"
                    Player.STATE_READY -> "播放中"
                    Player.STATE_ENDED -> "播放结束"
                    else -> status
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                Log.e("TvPlayer", "playback error", error)
                status = "播放失败: ${error.errorCodeName}"
            }
        }
        player.addListener(listener)
        onDispose { player.removeListener(listener) }
    }

    LaunchedEffect(connectTick) {
        control.connect(serverUrl, deviceId, deviceToken)
    }

    LaunchedEffect(pendingPlay) {
        val play = pendingPlay ?: return@LaunchedEffect
        streamUrl = play.url
        currentScreenId = play.screenId
        player.setMediaSource(
            RtspMediaSource.Factory()
                .setForceUseRtpTcp(true)
                .createMediaSource(MediaItem.fromUri(play.url)),
        )
        player.prepare()
        player.playWhenReady = true
        playing = true
        status = "播放 ${play.screenId}"
        control.reportCommandResult(play.commandId, true)
        control.reportStatus(play.screenId, true)
        pendingPlay = null
    }

    DisposableEffect(Unit) {
        onDispose { control.disconnect() }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black),
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
            contentAlignment = Alignment.Center,
        ) {
            AndroidView(
                factory = { viewContext ->
                    PlayerView(viewContext).apply {
                        useController = false
                        this.player = player
                    }
                },
                modifier = Modifier.fillMaxSize(),
            )
            if (!playing) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = "电视终端 M0",
                        color = Color(0xFFF2F7FF),
                        fontSize = 34.sp,
                        fontWeight = FontWeight.SemiBold,
                    )
                    Text(
                        text = "等待控制服务下发画面",
                        color = Color(0xFF7F95B5),
                        fontSize = 15.sp,
                        modifier = Modifier.padding(top = 10.dp),
                    )
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .background(Color(0xFF080E19))
                .padding(horizontal = 24.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = "${deviceId} / ${if (connected) "ONLINE" else "OFFLINE"} / ${currentScreenId ?: "NO SCREEN"}",
                    color = if (connected) Color(0xFF5BD38A) else Color(0xFFFF667D),
                    fontSize = 11.sp,
                    letterSpacing = 0.8.sp,
                )
                Text(
                    text = status,
                    color = Color(0xFF8E9AA6),
                    fontSize = 12.sp,
                    modifier = Modifier.padding(top = 3.dp),
                )
                if (streamUrl.isNotBlank()) {
                    Text(
                        text = streamUrl,
                        color = Color(0xFF66727D),
                        fontSize = 9.sp,
                        modifier = Modifier.padding(top = 2.dp),
                    )
                }
            }
            Button(onClick = { showSettings = true }) {
                Text("设置")
            }
            Button(onClick = { connectTick += 1 }) {
                Text("连接")
            }
        }
    }

    if (showSettings) {
        AlertDialog(
            onDismissRequest = { showSettings = false },
            title = { Text("电视终端设置") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = serverUrl,
                        onValueChange = { serverUrl = it },
                        singleLine = true,
                        label = { Text("控制服务地址") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = deviceId,
                        onValueChange = { deviceId = it },
                        singleLine = true,
                        label = { Text("设备 ID") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = deviceToken,
                        onValueChange = { deviceToken = it },
                        singleLine = true,
                        label = { Text("设备令牌") },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text(
                        text = "填写推流机的局域网地址，例如 http://192.168.1.100:8080",
                        color = Color(0xFF8E9AA6),
                        fontSize = 11.sp,
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        prefs.edit()
                            .putString("serverUrl", serverUrl)
                            .putString("deviceId", deviceId)
                            .putString("deviceToken", deviceToken)
                            .apply()
                        showSettings = false
                        connectTick += 1
                    },
                ) {
                    Text("保存并连接")
                }
            },
            dismissButton = {
                TextButton(onClick = { showSettings = false }) {
                    Text("取消")
                }
            },
        )
    }
}
