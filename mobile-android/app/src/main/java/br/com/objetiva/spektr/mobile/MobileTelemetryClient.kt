package br.com.objetiva.spektr.mobile

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.StatFs
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.concurrent.TimeUnit
import kotlin.math.round

object MobileTelemetryClient {
    const val PREFS = "spektr_mobile_prefs"
    const val DEFAULT_API = "https://api-spektr.objetivaatacadista.com.br"
    private val JSON = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    fun deviceModel(): String {
        val mfg = Build.MANUFACTURER.orEmpty().trim()
        val mdl = Build.MODEL.orEmpty().trim()
        return if (mdl.startsWith(mfg, ignoreCase = true)) mdl else "$mfg $mdl".trim()
    }

    fun enroll(context: Context, enrollToken: String, ownerName: String, deviceName: String): Pair<Boolean, String> {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val apiBase = prefs.getString("api_base", DEFAULT_API) ?: DEFAULT_API
        val body = JSONObject()
            .put("enroll_token", enrollToken.trim().uppercase())
            .put("device_name", deviceName.trim())
            .put("owner_name", ownerName.trim())
            .put("platform", "android")
            .put("os_version", "Android ${Build.VERSION.RELEASE}")
            .put("device_model", deviceModel())
            .put("app_version", "1.0.0-apk")

        return try {
            val req = Request.Builder()
                .url("${apiBase.trimEnd('/')}/api/mobile/enroll")
                .post(body.toString().toRequestBody(JSON))
                .build()
            client.newCall(req).execute().use { resp ->
                val raw = resp.body?.string() ?: "{}"
                val j = JSONObject(raw)
                if (resp.isSuccessful && j.optBoolean("ok")) {
                    prefs.edit()
                        .putString("device_id", j.optString("device_id"))
                        .putString("device_token", j.optString("device_token"))
                        .putString("client_name", j.optString("client_name", "Spektr RMM"))
                        .putString("owner_name", ownerName.trim())
                        .putString("device_name", deviceName.trim())
                        .apply()
                    Pair(true, "Pareado com sucesso!")
                } else {
                    Pair(false, j.optString("error", "Falha HTTP ${resp.code}"))
                }
            }
        } catch (e: Exception) {
            Pair(false, "Erro de rede: ${e.message}")
        }
    }

    fun sendHeartbeat(context: Context): Boolean {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val token = prefs.getString("device_token", "") ?: ""
        val apiBase = prefs.getString("api_base", DEFAULT_API) ?: DEFAULT_API
        if (token.isBlank()) return false

        val batIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = batIntent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = batIntent?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val batPct = if (level >= 0 && scale > 0) (level * 100) / scale else null
        val status = batIntent?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL

        val stat = StatFs(Environment.getDataDirectory().path)
        val totalGb = round((stat.totalBytes / 1_073_741_824.0) * 10.0) / 10.0
        val usedGb = round(((stat.totalBytes - stat.availableBytes) / 1_073_741_824.0) * 10.0) / 10.0

        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val caps = cm.getNetworkCapabilities(cm.activeNetwork)
        val netType = when {
            caps == null -> "Offline"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Dados Móveis"
            caps.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet"
            else -> "Conectado"
        }

        val body = JSONObject()
            .put("battery_pct", batPct)
            .put("battery_charging", charging)
            .put("storage_used_gb", usedGb)
            .put("storage_total_gb", totalGb)
            .put("network_type", netType)
            .put("os_version", "Android ${Build.VERSION.RELEASE}")
            .put("app_version", "1.0.0-apk")

        return try {
            val req = Request.Builder()
                .url("${apiBase.trimEnd('/')}/api/mobile/heartbeat")
                .addHeader("X-Mobile-Token", token)
                .post(body.toString().toRequestBody(JSON))
                .build()
            client.newCall(req).execute().use { it.isSuccessful }
        } catch (_: Exception) {
            false
        }
    }

    fun openTicket(context: Context, subject: String, description: String): Pair<Boolean, String> {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val token = prefs.getString("device_token", "") ?: ""
        val apiBase = prefs.getString("api_base", DEFAULT_API) ?: DEFAULT_API
        if (token.isBlank()) return Pair(false, "Aparelho não pareado")

        val body = JSONObject()
            .put("subject", subject.trim())
            .put("description", description.trim())
            .put("priority", "normal")

        return try {
            val req = Request.Builder()
                .url("${apiBase.trimEnd('/')}/api/mobile/ticket")
                .addHeader("X-Mobile-Token", token)
                .post(body.toString().toRequestBody(JSON))
                .build()
            client.newCall(req).execute().use { resp ->
                val j = JSONObject(resp.body?.string() ?: "{}")
                if (resp.isSuccessful && j.optBoolean("ok")) {
                    Pair(true, "Chamado ${j.optString("ticket_number")} aberto!")
                } else {
                    Pair(false, j.optString("error", "Falha ao abrir chamado"))
                }
            }
        } catch (e: Exception) {
            Pair(false, "Erro: ${e.message}")
        }
    }
}
