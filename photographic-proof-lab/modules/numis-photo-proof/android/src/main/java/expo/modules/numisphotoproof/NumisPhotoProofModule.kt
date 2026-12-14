package expo.modules.numisphotoproof

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Rect
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import androidx.exifinterface.media.ExifInterface
import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenter
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.io.File
import java.nio.FloatBuffer
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Phase 1 only. No network image requests, inventory, camera, auth or marketplace operations. */
class NumisPhotoProofModule : Module() {
  private val lock = Any()
  private var segmenter: SubjectSegmenter? = null
  private var session: OrtSession? = null
  private val algorithm = "numis-photo-proof-v1-native-rgb-mask"
  private fun context(): Context = appContext.reactContext ?: error("Native context unavailable")
  private fun now() = SystemClock.elapsedRealtimeNanos() / 1_000_000.0
  private fun hash(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input -> val buffer = ByteArray(65536); while (true) { val n = input.read(buffer); if (n < 0) break; digest.update(buffer, 0, n) } }
    return digest.digest().joinToString("") { "%02x".format(it) }
  }
  private fun modelInfo() = JSONObject(context().assets.open("model.json").bufferedReader().use { it.readText() })
  private fun modelFile(): File {
    val expected = modelInfo().getString("sha256")
    val file = File(context().filesDir, "numis-photo-proof/models/$expected.onnx")
    file.parentFile!!.mkdirs()
    if (!file.exists()) context().assets.open("u2netp.onnx").use { input -> file.outputStream().use { input.copyTo(it) } }
    require(hash(file) == expected) { "Bundled ONNX model integrity failed" }
    return file
  }
  private fun mlkit(): SubjectSegmenter {
    if (segmenter == null) segmenter = SubjectSegmentation.getClient(SubjectSegmenterOptions.Builder().enableForegroundConfidenceMask().build())
    return segmenter!!
  }
  private fun onnx(): OrtSession {
    if (session == null) {
      val options = OrtSession.SessionOptions()
      options.setIntraOpNumThreads(2)
      options.setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
      try { session = OrtEnvironment.getEnvironment().createSession(modelFile().absolutePath, options) } finally { options.close() }
    }
    return session!!
  }
  override fun definition() = ModuleDefinition {
    Name("NumisPhotoProof")
    AsyncFunction("capabilitiesAsync") {
      val play = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context()) == ConnectionResult.SUCCESS
      listOf(
        mapOf("engine" to "apple-vision", "available" to false, "reason" to "Apple Vision requires iOS 17+"),
        mapOf("engine" to "mlkit-subject", "available" to (Build.VERSION.SDK_INT >= 24 && play), "reason" to "ML Kit beta; Google Play services model download required before offline use"),
        mapOf("engine" to "onnx-u2netp", "available" to (context().assets.list("")?.contains("u2netp.onnx") == true && context().assets.list("")?.contains("model.json") == true), "reason" to "Evaluation weights must be bundled; commercial redistribution approval pending")
      )
    }
    AsyncFunction("prepareAsync") { engine: String -> synchronized(lock) {
      val started = now()
      if (engine == "onnx-u2netp") { onnx(); mapOf("ready" to true, "modelLoadMs" to now() - started) }
      else if (engine == "mlkit-subject") {
        val api = mlkit(); val installer = ModuleInstall.getClient(context())
        val available = Tasks.await(installer.areModulesAvailable(api), 30, TimeUnit.SECONDS).areModulesAvailable()
        if (!available) Tasks.await(installer.installModules(ModuleInstallRequest.newBuilder().addApi(api).build()), 30, TimeUnit.SECONDS)
        // installModules completes on scheduling, not on download completion. Never claim readiness early.
        mapOf("ready" to available, "modelLoadMs" to now() - started, "message" to if (available) "Ready" else "Google model download requested. Wait, then check readiness again.")
      } else error("Unsupported engine on this device")
    } }
    // Expo AsyncFunction executes on its background queue, not the UI thread.
    AsyncFunction("processAsync") { uri: String, engine: String -> synchronized(lock) { process(uri, engine) } }
    OnDestroy { synchronized(lock) { segmenter?.close(); session?.close(); segmenter = null; session = null } }
  }
  private fun decode(file: File): Bitmap {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.absolutePath, bounds)
    require(bounds.outWidth > 0 && bounds.outHeight > 0) { "Image format could not be decoded" }
    var sample = 1
    while (max(bounds.outWidth, bounds.outHeight) / sample > 4096) sample *= 2
    val decoded = BitmapFactory.decodeFile(file.absolutePath, BitmapFactory.Options().apply { inSampleSize = sample; inPreferredConfig = Bitmap.Config.ARGB_8888 }) ?: error("Image decode failed")
    val matrix = Matrix()
    when (ExifInterface(file).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.setScale(-1f, 1f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.setRotate(180f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.setScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.setRotate(90f)
      ExifInterface.ORIENTATION_TRANSVERSE -> { matrix.setRotate(90f); matrix.postScale(1f, -1f) }
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.setRotate(270f)
    }
    val oriented = if (!matrix.isIdentity) Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true) else decoded
    if (oriented !== decoded) decoded.recycle()
    val scale = min(1.0, 2048.0 / max(oriented.width, oriented.height))
    val result = if (scale < 1) Bitmap.createScaledBitmap(oriented, max(1, (oriented.width * scale).roundToInt()), max(1, (oriented.height * scale).roundToInt()), true) else oriented
    if (result !== oriented) oriented.recycle()
    return result
  }
  private fun onnxMask(source: Bitmap): FloatArray {
    val size = 320; val n = size * size
    val scaled = Bitmap.createScaledBitmap(source, size, size, true)
    val rgb = IntArray(n); scaled.getPixels(rgb, 0, size, 0, 0, size, size); if (scaled !== source) scaled.recycle()
    var maximum = 1f
    for (p in rgb) maximum = max(maximum, max(Color.red(p), max(Color.green(p), Color.blue(p))).toFloat())
    val means = floatArrayOf(.485f, .456f, .406f); val std = floatArrayOf(.229f, .224f, .225f); val input = FloatArray(n * 3)
    for (p in 0 until n) { input[p] = (Color.red(rgb[p]) / maximum - means[0]) / std[0]; input[n+p] = (Color.green(rgb[p]) / maximum - means[1]) / std[1]; input[2*n+p] = (Color.blue(rgb[p]) / maximum - means[2]) / std[2] }
    val model = onnx()
    OnnxTensor.createTensor(OrtEnvironment.getEnvironment(), FloatBuffer.wrap(input), longArrayOf(1,3,320,320)).use { tensor ->
      model.run(mapOf(model.inputNames.first() to tensor)).use { result ->
        val output = result[0] as? OnnxTensor ?: error("Unexpected ONNX output type")
        require(output.info.shape.contentEquals(longArrayOf(1,1,320,320))) { "Unexpected ONNX mask shape" }
        val values = FloatArray(n); output.floatBuffer.get(values)
        require(values.all { it.isFinite() }) { "Invalid ONNX probabilities" }
        val low = values.minOrNull()!!; val high = values.maxOrNull()!!
        require(high-low > 1e-6f) { "ONNX returned an empty or constant mask" }
        val maskPixels = IntArray(n) { i -> val alpha = (((values[i]-low)/(high-low)).coerceIn(0f,1f)*255).roundToInt(); Color.rgb(alpha,alpha,alpha) }
        val small = Bitmap.createBitmap(maskPixels, size, size, Bitmap.Config.ARGB_8888)
        val full = Bitmap.createScaledBitmap(small, source.width, source.height, true)
        val pixels = IntArray(source.width*source.height); full.getPixels(pixels,0,source.width,0,0,source.width,source.height)
        if (full !== small) full.recycle(); small.recycle()
        return FloatArray(pixels.size) { Color.red(pixels[it])/255f }
      }
    }
  }
  private fun mlkitMask(source: Bitmap): FloatArray {
    val api = mlkit()
    require(Tasks.await(ModuleInstall.getClient(context()).areModulesAvailable(api), 15, TimeUnit.SECONDS).areModulesAvailable()) { "ML Kit model not downloaded. Prepare the engine while online first." }
    val result = Tasks.await(api.process(InputImage.fromBitmap(source, 0)), 60, TimeUnit.SECONDS)
    val mask = result.foregroundConfidenceMask ?: error("ML Kit returned no subject mask")
    mask.rewind()
    require(mask.remaining() == source.width*source.height) { "ML Kit mask dimensions differ from source" }
    val values = FloatArray(mask.remaining()); mask.get(values)
    require(values.all { it.isFinite() }) { "Invalid ML Kit probabilities" }
    return values
  }
  private fun write(bitmap: Bitmap, file: File, format: Bitmap.CompressFormat, quality: Int) {
    file.outputStream().use { require(bitmap.compress(format, quality, it)) { "Photograph export failed" } }
  }
  private fun process(uri: String, engine: String): Map<String, Any> {
    require(engine == "mlkit-subject" || engine == "onnx-u2netp") { "Unsupported segmentation engine" }
    val started = now(); val source = File(Uri.parse(uri).path ?: error("Missing photo path"))
    require(uri.startsWith("file://") && source.canonicalPath.startsWith(context().cacheDir.canonicalPath + File.separator)) { "Only gallery copies in app cache are accepted" }
    require(source.length() in 1..25_165_824) { "Original must be nonempty and at most 24 MB" }
    val sourceHash = hash(source); val root = File(context().filesDir, "numis-photo-proof/v1/$sourceHash"); root.mkdirs()
    val original = File(root, "original.image")
    if (!original.exists()) source.copyTo(original)
    require(hash(original) == sourceHash) { "Original archive hash mismatch" }
    val archiveMs = now()-started
    val version = if (engine == "onnx-u2netp") modelInfo().getString("sha256") else "mlkit-16.0.0-beta1-gms-${GoogleApiAvailability.getInstance().getApkVersion(context())}"
    val output = File(root, "$engine-$algorithm-$version"); output.mkdirs(); val receipt = File(output,"result.json")
    if (receipt.exists() && listOf("transparent.png","white.jpg","white.png","source-mask.png").all { File(output,it).exists() }) {
      val cached = JSONObject(receipt.readText()); val hashes = cached.optJSONObject("assetHashes")
      val intact = hashes != null && listOf("transparent.png","white.jpg","white.png","source-mask.png").all { name -> hash(File(output,name)) == hashes.optString(name) }
      if (intact) { cached.put("cached",true); return jsonMap(cached) }
    }
    val decodeStart = now(); val bitmap = decode(original); val decodeMs = now()-decodeStart
    try {
      val loadStart = now(); if (engine == "onnx-u2netp") onnx() else mlkit(); val loadMs = now()-loadStart
      val inferenceStart = now(); val probabilities = if (engine == "onnx-u2netp") onnxMask(bitmap) else mlkitMask(bitmap); val inferenceMs = now()-inferenceStart
      val renderStart = now(); val w=bitmap.width; val h=bitmap.height; val pixels=IntArray(w*h); bitmap.getPixels(pixels,0,w,0,0,w,h)
      var left=w; var top=h; var right=-1; var bottom=-1; var occupied=0
      val maskPixels=IntArray(pixels.size)
      for (i in pixels.indices) {
        val a=(probabilities[i].coerceIn(0f,1f)*255).roundToInt(); val x=i%w; val y=i/w
        if (a>=8) { left=min(left,x); top=min(top,y); right=max(right,x); bottom=max(bottom,y); occupied++ }
        // Only the mask changes alpha. Never use provider RGB or heal/smooth the coin surface.
        pixels[i]=Color.argb(a*Color.alpha(pixels[i])/255,Color.red(pixels[i]),Color.green(pixels[i]),Color.blue(pixels[i])); maskPixels[i]=Color.rgb(a,a,a)
      }
      require(right>=left && bottom>=top && occupied>pixels.size*.005 && occupied<pixels.size*.90) { "No isolated foreground. This sample failed; original retained." }
      require(left>0 && top>0 && right<w-1 && bottom<h-1) { "Foreground touches the photo edge; complete silhouette is not established" }
      val cutout=Bitmap.createBitmap(pixels,w,h,Bitmap.Config.ARGB_8888); val mask=Bitmap.createBitmap(maskPixels,w,h,Bitmap.Config.ARGB_8888)
      val side=1200; val scale=1080.0/max(right-left+1,bottom-top+1); val tw=max(1,((right-left+1)*scale).roundToInt()); val th=max(1,((bottom-top+1)*scale).roundToInt())
      val dx=(side-tw)/2; val dy=(side-th)/2; val from=Rect(left,top,right+1,bottom+1); val to=Rect(dx,dy,dx+tw,dy+th); val paint=Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
      val transparent=Bitmap.createBitmap(side,side,Bitmap.Config.ARGB_8888); Canvas(transparent).drawBitmap(cutout,from,to,paint)
      val white=Bitmap.createBitmap(side,side,Bitmap.Config.ARGB_8888); Canvas(white).apply { drawColor(Color.WHITE); drawBitmap(transparent,0f,0f,paint) }
      try { write(transparent,File(output,"transparent.png"),Bitmap.CompressFormat.PNG,100); write(white,File(output,"white.jpg"),Bitmap.CompressFormat.JPEG,95); write(white,File(output,"white.png"),Bitmap.CompressFormat.PNG,100); write(mask,File(output,"source-mask.png"),Bitmap.CompressFormat.PNG,100) }
      finally { cutout.recycle(); mask.recycle(); transparent.recycle(); white.recycle() }
      val originalAfter=hash(original); require(originalAfter==sourceHash && hash(source)==sourceHash) { "Original evidence changed" }
      val result=mapOf<String,Any>("engine" to engine,"sourceHash" to sourceHash,"originalHashAfter" to originalAfter,"originalUri" to Uri.fromFile(original).toString(),"transparentUri" to Uri.fromFile(File(output,"transparent.png")).toString(),"whiteUri" to Uri.fromFile(File(output,"white.jpg")).toString(),"whitePngUri" to Uri.fromFile(File(output,"white.png")).toString(),"maskUri" to Uri.fromFile(File(output,"source-mask.png")).toString(),"width" to side,"height" to side,"sourceWidth" to w,"sourceHeight" to h,"bounds" to listOf(dx,dy,tw,th),"cached" to false,"modelVersion" to version,"device" to "${Build.MANUFACTURER} ${Build.MODEL} Android ${Build.VERSION.RELEASE}","timings" to mapOf("archiveMs" to archiveMs,"decodeMs" to decodeMs,"modelLoadMs" to loadMs,"inferenceMs" to inferenceMs,"renderMs" to now()-renderStart,"totalMs" to now()-started),"warnings" to listOf("Silhouette and shadows require visual acceptance; no circle, morphology or surface reconstruction applied.","Working raster capped at 2048px; original bytes retained. Platform filtered aspect-preserving resampling; no colour/contrast correction."))
      val verified = result + ("assetHashes" to listOf("transparent.png","white.jpg","white.png","source-mask.png").associateWith { name -> hash(File(output,name)) })
      receipt.writeText(JSONObject(verified).toString()); return verified
    } finally { bitmap.recycle() }
  }
  private fun jsonMap(value: JSONObject): Map<String,Any> = value.keys().asSequence().associateWith { key ->
    fun unwrap(v: Any): Any = when(v) { is JSONObject -> jsonMap(v); is org.json.JSONArray -> (0 until v.length()).map { unwrap(v.get(it)) }; else -> v }
    unwrap(value.get(key))
  }
}
