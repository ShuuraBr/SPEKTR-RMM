package br.com.objetiva.spektr.mobile

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.Gravity
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import kotlin.concurrent.thread

class MainActivity : AppCompatActivity() {

    private lateinit var rootLayout: LinearLayout

    private val projectionLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val svcIntent = Intent(this, ScreenCaptureService::class.java).apply {
                action = ScreenCaptureService.ACTION_START
                putExtra(ScreenCaptureService.EXTRA_RESULT_CODE, result.resultCode)
                putExtra(ScreenCaptureService.EXTRA_DATA, result.data)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(svcIntent)
            } else {
                startService(svcIntent)
            }
            Toast.makeText(this, "Controle Remoto Spektr ativo!", Toast.LENGTH_SHORT).show()
            renderUI()
        } else {
            Toast.makeText(this, "Permissão de captura negada.", Toast.LENGTH_SHORT).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#050810"))
            isFillViewport = true
        }
        rootLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 72, 48, 72)
        }
        scroll.addView(rootLayout)
        setContentView(scroll)
        renderUI()
    }

    override fun onResume() {
        super.onResume()
        renderUI()
    }

    private fun cardDrawable(bgHex: String, strokeHex: String): GradientDrawable =
        GradientDrawable().apply {
            setColor(Color.parseColor(bgHex))
            setStroke(2, Color.parseColor(strokeHex))
            cornerRadius = 28f
        }

    private fun makeButton(label: String, bgHex: String, onClick: () -> Unit): Button =
        Button(this).apply {
            text = label
            setTextColor(Color.WHITE)
            textSize = 14f
            isAllCaps = false
            typeface = Typeface.DEFAULT_BOLD
            background = cardDrawable(bgHex, bgHex)
            setPadding(32, 26, 32, 26)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = 20 }
            setOnClickListener { onClick() }
        }

    private fun makeInput(hintText: String, initial: String = ""): EditText =
        EditText(this).apply {
            hint = hintText
            setText(initial)
            setTextColor(Color.WHITE)
            setHintTextColor(Color.parseColor("#64748B"))
            background = cardDrawable("#0A1024", "#334155")
            setPadding(28, 22, 28, 22)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { topMargin = 16 }
        }

    private fun renderUI() {
        rootLayout.removeAllViews()
        val prefs = getSharedPreferences(MobileTelemetryClient.PREFS, Context.MODE_PRIVATE)
        val token = prefs.getString("device_token", "") ?: ""

        // Header
        rootLayout.addView(TextView(this).apply {
            text = "⚡ SPEKTR RMM"
            setTextColor(Color.WHITE)
            textSize = 24f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
        })
        rootLayout.addView(TextView(this).apply {
            text = "Android Enterprise Control Agent"
            setTextColor(Color.parseColor("#00965E"))
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            setPadding(0, 6, 0, 36)
        })

        if (token.isBlank()) {
            val deepToken = intent?.data?.getQueryParameter("token")
                ?: intent?.data?.getQueryParameter("enroll")
                ?: ""
            val txtCode = makeInput("Código de Pareamento (QR Code)", deepToken)
            val txtOwner = makeInput("Seu Nome (Colaborador)")
            val txtDev = makeInput("Nome do Aparelho", MobileTelemetryClient.deviceModel())

            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                background = cardDrawable("#000928", "#0E2E9B")
                setPadding(36, 36, 36, 36)
            }
            card.addView(TextView(this).apply {
                text = "Parear Aparelho Corporativo"
                setTextColor(Color.WHITE)
                textSize = 17f
                typeface = Typeface.DEFAULT_BOLD
            })
            card.addView(txtCode)
            card.addView(txtOwner)
            card.addView(txtDev)
            card.addView(makeButton("Ativar Spektr Mobile", "#00965E") {
                val c = txtCode.text.toString().trim()
                val o = txtOwner.text.toString().trim()
                val d = txtDev.text.toString().trim()
                if (c.isEmpty() || o.isEmpty() || d.isEmpty()) {
                    Toast.makeText(this, "Preencha todos os campos", Toast.LENGTH_SHORT).show()
                    return@makeButton
                }
                thread {
                    val (ok, msg) = MobileTelemetryClient.enroll(this, c, o, d)
                    if (ok) MobileTelemetryClient.sendHeartbeat(this)
                    runOnUiThread {
                        Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
                        renderUI()
                    }
                }
            })
            rootLayout.addView(card)
            return
        }

        // Dashboard Pareado
        val devName = prefs.getString("device_name", MobileTelemetryClient.deviceModel()) ?: ""
        val ownerName = prefs.getString("owner_name", "") ?: ""
        val clientName = prefs.getString("client_name", "Spektr RMM") ?: ""
        val accActive = SpektrAccessibilityService.instance != null
        val capActive = ScreenCaptureService.isRunning

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = cardDrawable("#000928", "#00965E")
            setPadding(36, 36, 36, 36)
        }
        card.addView(TextView(this).apply {
            text = "● Conectado · $clientName"
            setTextColor(Color.parseColor("#00965E"))
            textSize = 12f
            typeface = Typeface.DEFAULT_BOLD
        })
        card.addView(TextView(this).apply {
            text = devName
            setTextColor(Color.WHITE)
            textSize = 20f
            typeface = Typeface.DEFAULT_BOLD
            setPadding(0, 6, 0, 2)
        })
        card.addView(TextView(this).apply {
            text = "$ownerName · Android ${Build.VERSION.RELEASE}"
            setTextColor(Color.parseColor("#94A3B8"))
            textSize = 13f
            setPadding(0, 0, 0, 24)
        })

        // Status 1: Acessibilidade (toque/gestos remotos)
        card.addView(TextView(this).apply {
            text = if (accActive) "✅ Controle Remoto (Toques): ATIVADO" else "⚠️ Controle Remoto (Toques): Desativado"
            setTextColor(if (accActive) Color.parseColor("#34D399") else Color.parseColor("#FBBF24"))
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
        })
        if (!accActive) {
            card.addView(makeButton("1. Ativar Controle Remoto (Acessibilidade)", "#0E2E9B") {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            })
        }

        // Status 2: Espelhamento de Tela (MediaProjection)
        card.addView(TextView(this).apply {
            text = if (capActive) "✅ Sessão Remota (Tela): PRONTA / ONLINE" else "📱 Sessão Remota (Tela): Inativa"
            setTextColor(if (capActive) Color.parseColor("#34D399") else Color.parseColor("#CBD5E1"))
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            setPadding(0, 24, 0, 0)
        })
        if (!capActive) {
            card.addView(makeButton("2. Liberar Acesso Remoto para TI", "#00965E") {
                val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as MediaProjectionManager
                projectionLauncher.launch(mpm.createScreenCaptureIntent())
            })
        } else {
            card.addView(makeButton("Encerrar Acesso Remoto", "#DC2626") {
                val stopIntent = Intent(this, ScreenCaptureService::class.java).apply {
                    action = ScreenCaptureService.ACTION_STOP
                }
                startService(stopIntent)
                renderUI()
            })
        }

        // Telemetria e Suporte TI
        card.addView(makeButton("🔄 Sincronizar Telemetria Agora", "#1E293B") {
            thread {
                val ok = MobileTelemetryClient.sendHeartbeat(this)
                runOnUiThread {
                    Toast.makeText(this, if (ok) "Telemetria enviada!" else "Falha ao sincronizar", Toast.LENGTH_SHORT).show()
                }
            }
        })

        card.addView(makeButton("🆘 Pedir Suporte TI", "#0E2E9B") {
            val box = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                setPadding(40, 24, 40, 12)
            }
            val inpSubj = makeInput("Assunto do chamado")
            val inpDesc = makeInput("Descreva o problema")
            box.addView(inpSubj)
            box.addView(inpDesc)
            AlertDialog.Builder(this)
                .setTitle("Abrir Chamado TI")
                .setView(box)
                .setPositiveButton("Enviar") { _, _ ->
                    val s = inpSubj.text.toString().trim()
                    if (s.isNotEmpty()) {
                        thread {
                            val (_, msg) = MobileTelemetryClient.openTicket(this, s, inpDesc.text.toString())
                            runOnUiThread { Toast.makeText(this, msg, Toast.LENGTH_LONG).show() }
                        }
                    }
                }
                .setNegativeButton("Cancelar", null)
                .show()
        })

        card.addView(makeButton("Desvincular Aparelho", "#334155") {
            prefs.edit().clear().apply()
            renderUI()
        })

        rootLayout.addView(card)

        // Heartbeat automático ao abrir
        thread { MobileTelemetryClient.sendHeartbeat(this) }
    }
}
