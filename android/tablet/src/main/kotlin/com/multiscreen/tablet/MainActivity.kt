package com.multiscreen.tablet

import android.content.Context
import android.os.Bundle
import android.view.LayoutInflater
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items as gridItems
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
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
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.input.pointer.PointerId
import androidx.compose.ui.input.pointer.pointerInput
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import androidx.lifecycle.Lifecycle
import org.webrtc.EglBase
import org.webrtc.RendererCommon
import org.webrtc.SurfaceViewRenderer
import androidx.lifecycle.LifecycleEventObserver
import com.multiscreen.shared.DeviceDto
import com.multiscreen.shared.ScreenDto
import com.multiscreen.shared.TouchEvent
import kotlinx.coroutines.launch
import kotlin.math.roundToInt
import java.util.UUID

@androidx.annotation.OptIn(UnstableApi::class)
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            TabletTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    TabletDashboard()
                }
            }
        }
    }
}

@Composable
private fun TabletTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Color(0xFFF5A524),
            background = Color(0xFF080A0C),
            surface = Color(0xFF0E1216),
            onBackground = Color(0xFFE9E4D8),
            onSurface = Color(0xFFE9E4D8),
        ),
        content = content,
    )
}

@androidx.annotation.OptIn(UnstableApi::class)
private class ScreenPlayerStore(private val context: Context) {
    private val players = mutableMapOf<String, ExoPlayer>()

    fun get(screen: ScreenDto, streamUrl: String): ExoPlayer {
        val existing = players[screen.id]
        val currentUrl = existing?.currentMediaItem?.localConfiguration?.uri?.toString()
        if (existing != null && currentUrl == streamUrl) return existing

        existing?.release()
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(100, 300, 50, 100)
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()
        val player = ExoPlayer.Builder(context)
            .setLoadControl(loadControl)
            .build()
            .apply {
                volume = 0f
                setMediaItem(MediaItem.fromUri(streamUrl))
                prepare()
                playWhenReady = true
            }
        players[screen.id] = player
        return player
    }

    fun releaseAll() {
        players.values.forEach { it.release() }
        players.clear()
    }
}

@Composable
private fun TabletDashboard() {
    val context = LocalContext.current
    val launchActivity = context as? android.app.Activity
    val prefs = remember {
        context.getSharedPreferences("msc_connection", android.content.Context.MODE_PRIVATE)
    }
    val playerStore = remember { ScreenPlayerStore(context) }
    val scope = rememberCoroutineScope()
    var serverUrl by rememberSaveable {
        mutableStateOf(
            launchActivity?.intent?.getStringExtra("serverUrl")
                ?: prefs.getString("serverUrl", "http://127.0.0.1:8080")
                ?: "http://127.0.0.1:8080",
        )
    }
    var tabletToken by rememberSaveable {
        mutableStateOf(
            launchActivity?.intent?.getStringExtra("tabletToken")
                ?: prefs.getString("tabletToken", "dev-tablet-token")
                ?: "dev-tablet-token",
        )
    }
    var screens by remember { mutableStateOf<List<ScreenDto>>(emptyList()) }
    var devices by remember { mutableStateOf<List<DeviceDto>>(emptyList()) }
    var config by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var lastAction by remember { mutableStateOf("等待操作") }
    var selectedDevice by remember { mutableStateOf<DeviceDto?>(null) }
    var showSettings by remember { mutableStateOf(false) }
    var fullscreenScreen by remember { mutableStateOf<ScreenDto?>(null) }
    var reloadTick by remember { mutableStateOf(0) }
    var eventTick by remember { mutableStateOf(0) }
    var liveConnected by remember { mutableStateOf(false) }

    val api = remember(serverUrl, tabletToken) { TabletApi(serverUrl, tabletToken) }
    val eventClient = remember {
        TabletEventClient(
            onEvent = { eventTick += 1 },
            onTouchResult = { delivered, transport, _ ->
                lastAction = if (delivered) {
                    "触控已送达  ${transport ?: "ws"}"
                } else {
                    "触控未送达，请重试"
                }
            },
            onConnectionChanged = { liveConnected = it },
        )
    }
    val rtspBase = config["media.rtsp_base_url"] ?: "rtsp://127.0.0.1:8554"
    val webrtcBase = config["media.webrtc_base_url"] ?: "http://127.0.0.1:8889"

    fun refresh() {
        scope.launch {
            loading = true
            error = null
            runCatching { api.bootstrap() }
                .onSuccess { bootstrap ->
                    screens = bootstrap.screens
                    devices = bootstrap.devices
                    config = bootstrap.config
                    lastAction = "已同步 ${bootstrap.screens.size} 路画面"
                }
                .onFailure { error = it.message }
            loading = false
        }
    }

    fun sendPointer(
        screen: ScreenDto,
        action: String,
        x: Double,
        y: Double,
        button: String = "left",
        wheelDelta: Double? = null,
    ) {
        val event = TouchEvent(
            screenId = screen.id,
            eventId = UUID.randomUUID().toString(),
            action = action,
            x = x,
            y = y,
            button = button,
            wheelDelta = wheelDelta,
        )
        if (eventClient.sendTouch(event)) {
            if (action == "down") lastAction = "触控发送中…"
            return
        }
        scope.launch {
            runCatching { api.touch(event) }
                .onSuccess { delivered ->
                    if (action == "up" || action == "cancel") {
                        lastAction = if (delivered) "触控已送达" else "触控未送达"
                    }
                }
                .onFailure {
                    if (action == "down") lastAction = "触控失败: ${it.message}"
                }
        }
    }

    LaunchedEffect(reloadTick, eventTick) {
        refresh()
    }

    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, serverUrl, tabletToken) {
        eventClient.connect(serverUrl, tabletToken)
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME && !eventClient.connected) {
                eventClient.connect(serverUrl, tabletToken)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            eventClient.disconnect()
        }
    }

    DisposableEffect(playerStore) {
        onDispose { playerStore.releaseAll() }
    }

    Box(modifier = Modifier.fillMaxSize()) {
        if (fullscreenScreen == null) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(Color(0xFF080A0C))
                .statusBarsPadding()
                .padding(horizontal = 16.dp, vertical = 12.dp),
        ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column {
                Text(
                    text = "多屏控制",
                    color = Color(0xFFE9E4D8),
                    fontSize = 26.sp,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    text = "M0 CONTROL / NATIVE CLIENT",
                    color = Color(0xFFF5A524),
                    fontSize = 9.sp,
                    letterSpacing = 1.sp,
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Button(onClick = { showSettings = true }) {
                    Text("设置")
                }
                Button(onClick = { refresh() }, enabled = !loading) {
                    Text(if (loading) "同步中…" else "刷新")
                }
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 6.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "控制链路",
                color = Color(0xFF66727D),
                fontSize = 9.sp,
                letterSpacing = 0.8.sp,
            )
            Text(
                text = when {
                    liveConnected -> "● REALTIME"
                    error == null -> "● CONNECTED"
                    else -> "○ NO LINK"
                },
                color = if (error == null) Color(0xFF5BD38A) else Color(0xFFFF667D),
                fontSize = 9.sp,
                letterSpacing = 0.8.sp,
            )
        }

        error?.let {
            Text(
                text = it,
                color = Color(0xFFFF667D),
                fontSize = 11.sp,
                modifier = Modifier.padding(top = 4.dp),
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f)
                .padding(top = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight(),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    Column {
                        Text(
                            "画面预览",
                            color = Color(0xFFE9E4D8),
                            fontSize = 18.sp,
                            fontWeight = FontWeight.Medium,
                        )
                        Text(text = lastAction, color = Color(0xFF8E9AA6), fontSize = 11.sp)
                    }
                    Text(
                        text = "${screens.size} SOURCES",
                        color = Color(0xFF66727D),
                        fontSize = 9.sp,
                    )
                }

                if (screens.isEmpty()) {
                    Box(
                        modifier = Modifier.fillMaxSize(),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = if (loading) "正在读取画面…" else "没有画面。请确认控制服务和 bootstrap 接口。",
                            color = Color(0xFF8E9AA6),
                            fontSize = 13.sp,
                        )
                    }
                } else {
                    LazyVerticalGrid(
                        columns = GridCells.Adaptive(minSize = 280.dp),
                        modifier = Modifier.fillMaxSize(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        gridItems(screens, key = { it.id }) { screen ->
                            val streamUrl = "${rtspBase.trimEnd('/')}/${screen.streamPath}"
                            PreviewCard(
                                screen = screen,
                                player = playerStore.get(screen, streamUrl),
                                onOpen = { fullscreenScreen = screen },
                            )
                        }
                    }
                }
            }

            Column(
                modifier = Modifier
                    .width(238.dp)
                    .fillMaxHeight(),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(bottom = 6.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.Bottom,
                ) {
                    Text(
                        "电视控制",
                        color = Color(0xFFE9E4D8),
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Medium,
                    )
                    Text("切流", color = Color(0xFF66727D), fontSize = 9.sp)
                }

                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    items(devices, key = { it.id }) { device ->
                        Card(
                            onClick = { selectedDevice = device },
                            colors = CardDefaults.cardColors(containerColor = Color(0xFF0E1216)),
                            shape = RoundedCornerShape(4.dp),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Column(modifier = Modifier.padding(10.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    Text(device.name, color = Color(0xFFE9E4D8), fontSize = 13.sp)
                                    Text(
                                        text = if (device.status == "online") "●" else "○",
                                        color = if (device.status == "online") Color(0xFF5BD38A) else Color(0xFF66727D),
                                        fontSize = 10.sp,
                                    )
                                }
                                Text(
                                    text = device.id,
                                    color = Color(0xFF66727D),
                                    fontSize = 9.sp,
                                    letterSpacing = 0.5.sp,
                                )
                                Text(
                                    text = device.currentScreenName ?: "未分配画面",
                                    color = Color(0xFF8E9AA6),
                                    fontSize = 10.sp,
                                    modifier = Modifier.padding(top = 3.dp),
                                )
                            }
                        }
                    }
                }
            }
        }
        }
        }

        fullscreenScreen?.let { screen ->
            val whepUrl = "${webrtcBase.trimEnd('/')}/${screen.streamPath}/whep"
            FullscreenPreview(
                screen = screen,
                whepUrl = whepUrl,
                lastAction = lastAction,
                onClose = { fullscreenScreen = null },
                onPointer = { action, x, y, button, wheelDelta ->
                    sendPointer(screen, action, x, y, button, wheelDelta)
                },
            )
        }
    }

    selectedDevice?.let { device ->
        AlertDialog(
            onDismissRequest = { selectedDevice = null },
            title = { Text("切换 ${device.name}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    screens.forEach { screen ->
                        TextButton(
                            onClick = {
                                scope.launch {
                                    runCatching { api.play(device.id, screen.id) }
                                        .onSuccess { delivered ->
                                            lastAction = if (delivered) {
                                                "已下发 ${device.id} → ${screen.name}"
                                            } else {
                                                "已提交 ${device.id} → ${screen.name}，电视当前离线"
                                            }
                                        }
                                        .onFailure { lastAction = "切流失败: ${it.message}" }
                                    selectedDevice = null
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("${screen.name}  ·  ${screen.id}")
                        }
                    }
                }
            },
            confirmButton = {},
            dismissButton = {
                TextButton(onClick = { selectedDevice = null }) {
                    Text("取消")
                }
            },
        )
    }

    if (showSettings) {
        AlertDialog(
            onDismissRequest = { showSettings = false },
            title = { Text("连接设置") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = serverUrl,
                        onValueChange = { serverUrl = it },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text("控制服务地址") },
                        singleLine = true,
                    )
                    OutlinedTextField(
                        value = tabletToken,
                        onValueChange = { tabletToken = it },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text("平板令牌") },
                        singleLine = true,
                    )
                    Text(
                        text = "填写推流机的局域网地址，例如 http://192.168.1.100:8080。通过 ADB 调试时，先执行 adb reverse tcp:8080 tcp:8080 和 tcp:8554 tcp:8554。",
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
                            .putString("tabletToken", tabletToken)
                            .apply()
                        showSettings = false
                        reloadTick += 1
                    },
                ) {
                    Text("应用并刷新")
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

private fun createPlayerView(context: Context): PlayerView =
    LayoutInflater.from(context).inflate(R.layout.player_view_texture, null, false) as PlayerView

@androidx.annotation.OptIn(UnstableApi::class)
@Composable
private fun PreviewCard(
    screen: ScreenDto,
    player: ExoPlayer,
    onOpen: () -> Unit,
) {
    Card(
        onClick = onOpen,
        shape = RoundedCornerShape(6.dp),
        colors = CardDefaults.cardColors(containerColor = Color(0xFF0E1216)),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .aspectRatio(16f / 9f)
                    .background(Color(0xFF050709)),
            ) {
                AndroidView(
                    factory = { viewContext ->
                        createPlayerView(viewContext).apply {
                            this.player = player
                        }
                    },
                    modifier = Modifier.fillMaxSize(),
                )
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .clickable(onClick = onOpen),
                )
                Text(
                    text = screen.name,
                    color = Color.White,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(12.dp),
                )
                Text(
                    text = "OPEN FULLSCREEN",
                    color = Color(0xFFF5A524),
                    fontSize = 8.sp,
                    letterSpacing = 0.8.sp,
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(10.dp),
                )
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 12.dp, vertical = 9.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(screen.id, color = Color(0xFF8E9AA6), fontSize = 10.sp)
                Text(
                    text = if (screen.status == "online") "LIVE" else "RTSP",
                    color = if (screen.status == "online") Color(0xFF5BD38A) else Color(0xFF66727D),
                    fontSize = 9.sp,
                )
            }
        }
    }
}

@androidx.annotation.OptIn(UnstableApi::class)
@Composable
private fun FullscreenPreview(
    screen: ScreenDto,
    whepUrl: String,
    lastAction: String,
    onClose: () -> Unit,
    onPointer: (String, Double, Double, String, Double?) -> Unit,
) {
    val context = LocalContext.current
    val eglBase = remember { EglBase.create() }
    val renderer = remember {
        SurfaceViewRenderer(context).apply {
            init(eglBase.eglBaseContext, null)
            setScalingType(RendererCommon.ScalingType.SCALE_ASPECT_FIT)
            setEnableHardwareScaler(true)
        }
    }
    var whepStatus by remember { mutableStateOf("WHEP 连接中…") }
    val whepClient = remember {
        WhepClient(
            context = context,
            eglBase = eglBase,
            onTrack = { track -> track.addSink(renderer) },
            onStatus = { whepStatus = it },
        )
    }
    var lastMoveSent by remember { mutableStateOf(0L) }
    var touchPoint by remember { mutableStateOf<Offset?>(null) }
    var viewButton by remember { mutableStateOf("left") }
    var controlsVisible by remember { mutableStateOf(false) }

    LaunchedEffect(whepUrl) {
        whepClient.connect(whepUrl)
    }
    DisposableEffect(Unit) {
        onDispose {
            whepClient.close()
            renderer.release()
            eglBase.release()
        }
    }

    BackHandler(onBack = onClose)

    val activity = context as? android.app.Activity
    DisposableEffect(Unit) {
        val controller = activity?.let {
            WindowCompat.getInsetsController(it.window, it.window.decorView)
        }
        controller?.apply {
            systemBarsBehavior =
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
        onDispose {
            controller?.show(WindowInsetsCompat.Type.systemBars())
        }
    }

    val frameAspect = 16f / 9f
    Box(
        modifier = Modifier.fillMaxSize().background(Color.Black),
        contentAlignment = Alignment.Center,
    ) {
        AndroidView(
            factory = { renderer },
            modifier = Modifier.aspectRatio(frameAspect),
        )

        Box(
            modifier = Modifier
                .fillMaxSize()
                .pointerInput(screen.id, whepUrl) {
                    awaitEachGesture {
                        val down = awaitFirstDown()
                        fun normalized(position: Offset): Pair<Double, Double> {
                            val boxAspect = size.width.toFloat() / size.height.toFloat()
                            val videoWidth = if (boxAspect > frameAspect) {
                                size.height * frameAspect
                            } else {
                                size.width.toFloat()
                            }
                            val videoHeight = videoWidth / frameAspect
                            val left = (size.width - videoWidth) / 2f
                            val top = (size.height - videoHeight) / 2f
                            val x = ((position.x - left) / videoWidth).coerceIn(0f, 1f).toDouble()
                            val y = ((position.y - top) / videoHeight).coerceIn(0f, 1f).toDouble()
                            return x to y
                        }

                        val positions = mutableMapOf<PointerId, Offset>()
                        positions[down.id] = down.position
                        var lastPosition = down.position
                        var dragging = false
                        var pinchDistance: Float? = null

                        fun beginDrag(position: Offset) {
                            val (x, y) = normalized(position)
                            onPointer("down", x, y, viewButton, null)
                            dragging = true
                        }

                        fun endDrag(position: Offset) {
                            val (x, y) = normalized(position)
                            onPointer("up", x, y, viewButton, null)
                            dragging = false
                        }

                        beginDrag(down.position)
                        touchPoint = down.position

                        while (true) {
                            val event = awaitPointerEvent()
                            var anyPressed = false
                            for (change in event.changes) {
                                if (change.pressed) {
                                    positions[change.id] = change.position
                                    anyPressed = true
                                } else {
                                    positions.remove(change.id)
                                }
                            }
                            if (!anyPressed) break

                            if (positions.size >= 2) {
                                if (dragging) {
                                    endDrag(lastPosition)
                                }
                                val points = positions.values.take(2)
                                val centroid = Offset(
                                    (points[0].x + points[1].x) / 2f,
                                    (points[0].y + points[1].y) / 2f,
                                )
                                val dx = points[0].x - points[1].x
                                val dy = points[0].y - points[1].y
                                val distance = kotlin.math.sqrt(dx * dx + dy * dy)
                                pinchDistance?.let { previous ->
                                    val delta = previous - distance
                                    if (kotlin.math.abs(delta) > 1.5f) {
                                        val (x, y) = normalized(centroid)
                                        onPointer("wheel", x, y, "left", delta * 2.0)
                                    }
                                }
                                pinchDistance = distance
                                lastPosition = centroid
                                touchPoint = centroid
                            } else {
                                val position = positions.values.firstOrNull() ?: break
                                pinchDistance = null
                                if (!dragging) {
                                    beginDrag(position)
                                } else {
                                    val now = System.currentTimeMillis()
                                    if (now - lastMoveSent >= 16L) {
                                        lastMoveSent = now
                                        val (x, y) = normalized(position)
                                        onPointer("move", x, y, viewButton, null)
                                    }
                                }
                                lastPosition = position
                                touchPoint = position
                            }
                            event.changes.forEach { change ->
                                if (change.pressed) change.consume()
                            }
                        }
                        if (dragging) {
                            endDrag(lastPosition)
                        }
                        touchPoint = null
                    }
                },
        )

        Canvas(modifier = Modifier.fillMaxSize()) {
            val point = touchPoint ?: return@Canvas
            drawCircle(
                color = Color(0x44F5A524),
                radius = 34f,
                center = point,
            )
            drawCircle(
                color = Color(0xFFF5A524),
                radius = 34f,
                center = point,
                style = Stroke(width = 3f),
            )
        }

        if (controlsVisible) {
            Row(
                modifier = Modifier
                    .align(Alignment.TopCenter)
                    .fillMaxWidth()
                    .background(Color(0xCC000000))
                    .statusBarsPadding()
                    .padding(horizontal = 10.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                TextButton(onClick = onClose) {
                    Text("退出全屏", color = Color(0xFFF5A524))
                }
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(screen.name, color = Color.White, fontSize = 16.sp)
                    Text(
                        text = "TOUCH ENABLED / ${screen.id}",
                        color = Color(0xFF5BD38A),
                        fontSize = 8.sp,
                        letterSpacing = 0.6.sp,
                    )
                    Text(
                        text = "WHEP / $whepStatus",
                        color = Color(0xFF8E9AA6),
                        fontSize = 8.sp,
                    )
                }
                TextButton(
                    onClick = {
                        viewButton = if (viewButton == "left") "right" else "left"
                    },
                ) {
                    Text(
                        text = if (viewButton == "left") "视角:左键" else "视角:右键",
                        color = Color(0xFFF5A524),
                        fontSize = 10.sp,
                    )
                }
                TextButton(onClick = { controlsVisible = false }) {
                    Text("隐藏", color = Color(0xFFF5A524), fontSize = 10.sp)
                }
                Text(
                    text = lastAction,
                    color = Color(0xFFB8C7D9),
                    fontSize = 9.sp,
                    modifier = Modifier.width(200.dp),
                )
            }

            Text(
                text = "单指左键 · 双指捏合缩放 · 视角键切右键拖拽 · 左上退出",
                color = Color(0xFFB8C7D9),
                fontSize = 10.sp,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(Color(0xAA000000))
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            )
        } else {
            FloatingControlBall(onOpen = { controlsVisible = true })
        }
    }
}

@Composable
private fun FloatingControlBall(onOpen: () -> Unit) {
    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val density = LocalDensity.current
        val ballSize = 52.dp
        val ballPx = with(density) { ballSize.toPx() }
        val marginPx = with(density) { 18.dp.toPx() }
        val parentWidth = constraints.maxWidth.toFloat()
        val parentHeight = constraints.maxHeight.toFloat()
        var position by remember {
            mutableStateOf(
                Offset(
                    parentWidth - ballPx - marginPx,
                    (parentHeight * 0.62f).coerceIn(0f, parentHeight - ballPx),
                ),
            )
        }

        Box(
            modifier = Modifier
                .offset { IntOffset(position.x.roundToInt(), position.y.roundToInt()) }
                .size(ballSize)
                .background(Color(0xB3000000), CircleShape)
                .border(1.5.dp, Color(0xFFF5A524), CircleShape)
                .pointerInput(parentWidth, parentHeight, ballPx) {
                    awaitEachGesture {
                        val down = awaitFirstDown(requireUnconsumed = false)
                        down.consume()
                        var lastPosition = down.position
                        var totalMove = 0f
                        var dragging = false
                        while (true) {
                            val event = awaitPointerEvent()
                            val change = event.changes.firstOrNull { it.id == down.id } ?: break
                            if (!change.pressed) break
                            val delta = change.position - lastPosition
                            lastPosition = change.position
                            totalMove += delta.getDistance()
                            if (!dragging && totalMove > viewConfiguration.touchSlop) {
                                dragging = true
                            }
                            if (dragging) {
                                change.consume()
                                position = Offset(
                                    (position.x + delta.x).coerceIn(0f, parentWidth - ballPx),
                                    (position.y + delta.y).coerceIn(0f, parentHeight - ballPx),
                                )
                            }
                        }
                        if (!dragging) onOpen()
                    }
                },
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = "控",
                color = Color(0xFFF5A524),
                fontSize = 14.sp,
                fontWeight = FontWeight.SemiBold,
            )
        }
    }
}
