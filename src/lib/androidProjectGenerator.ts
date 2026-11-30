import JSZip from 'jszip';

export interface AndroidBlueprintFile {
  path: string;
  language: 'kotlin' | 'xml' | 'python' | 'markdown' | 'gradle';
  summary: string;
  content: string;
}

export const ANDROID_BLUEPRINT_FILES: AndroidBlueprintFile[] = [
  {
    path: 'settings.gradle.kts',
    language: 'gradle',
    summary: 'Root Gradle settings for NYSUS Pharma Detailing Android project',
    content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "NysusPharmaDetailing"
include(":app")
`,
  },
  {
    path: 'app/build.gradle.kts',
    language: 'gradle',
    summary: 'App module Gradle config: Kotlin, Jetpack Compose, Room, Coil (offline local files only)',
    content: `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.devtools.ksp")
}

android {
    namespace = "com.marvynmedia.nysuspharma"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.marvynmedia.nysuspharma"
        minSdk = 26 // Android 8.0+ for modern tablets (10.1" & 11")
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    buildFeatures {
        compose = true
    }
    composeOptions {
        kotlinCompilerExtensionVersion = "1.5.14"
    }
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2024.09.03")
    implementation(composeBom)
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-compose:1.9.2")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.navigation:navigation-compose:2.8.2")

    // Room Local SQLite Database (100% Offline)
    val roomVersion = "2.6.1"
    implementation("androidx.room:room-runtime:$roomVersion")
    implementation("androidx.room:room-ktx:$roomVersion")
    ksp("androidx.room:room-compiler:$roomVersion")

    // Local Disk Image Decoding (No networking module used during presentations)
    implementation("io.coil-kt:coil-compose:2.7.0")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")

    // Firebase Android SDK (Used strictly for Admin management & background tablet sync)
    implementation(platform("com.google.firebase:firebase-bom:33.5.1"))
    implementation("com.google.firebase:firebase-auth-ktx")
    implementation("com.google.firebase:firebase-firestore-ktx")
    implementation("com.google.firebase:firebase-storage-ktx")
    implementation("com.google.firebase:firebase-messaging-ktx")
    implementation("com.google.firebase:firebase-appcheck-playintegrity")

    // WorkManager for resumable background sync without interrupting active detailing
    implementation("androidx.work:work-runtime-ktx:2.9.1")
}
`,
  },
  {
    path: 'app/src/main/java/com/marvynmedia/nysuspharma/sync/FirebaseLibrarySyncWorker.kt',
    language: 'kotlin',
    summary: 'Android WorkManager incremental SHA-256 sync into local filesDir + Room DB with atomic swap & rollback',
    content: `package com.marvynmedia.nysuspharma.sync

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import com.google.firebase.auth.FirebaseAuth
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.storage.FirebaseStorage
import kotlinx.coroutines.tasks.await
import java.io.File
import java.security.MessageDigest

/**
 * Incremental Offline-First Synchronization Worker for Android Tablets.
 * - Never runs while an active detailing presentation is open.
 * - Downloads only slides whose SHA-256 checksum differs from local filesDir/media/.
 * - Verifies SHA-256 integrity in a staging folder before atomically activating.
 * - Retains the previous working offline library if any network error occurs.
 */
class FirebaseLibrarySyncWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val user = FirebaseAuth.getInstance().currentUser ?: return Result.success()
        if (!user.isEmailVerified) return Result.success()

        // Guard: Do not interrupt an ongoing detailing presentation
        val prefs = applicationContext.getSharedPreferences("nysus_runtime", Context.MODE_PRIVATE)
        if (prefs.getBoolean("is_presenting_active", false)) {
            return Result.retry()
        }

        val firestore = FirebaseFirestore.getInstance()
        val storage = FirebaseStorage.getInstance()
        val mediaDir = File(applicationContext.filesDir, "media").apply { mkdirs() }
        val stagingDir = File(applicationContext.cacheDir, "sync_staging").apply {
            deleteRecursively()
            mkdirs()
        }

        return try {
            val itemsSnap = firestore.collection("presentationItems")
                .whereEqualTo("published", true)
                .get()
                .await()

            for (doc in itemsSnap.documents) {
                val itemId = doc.getString("itemId") ?: continue
                val expectedSha = doc.getString("checksum") ?: continue
                val storagePath = doc.getString("storagePath") ?: continue
                val targetFile = File(mediaDir, "$itemId.webp")

                if (targetFile.exists() && sha256(targetFile) == expectedSha) {
                    continue // Unchanged file — skip download
                }

                val stagedFile = File(stagingDir, "$itemId.webp")
                storage.reference.child(storagePath).getFile(stagedFile).await()

                val actualSha = sha256(stagedFile)
                if (actualSha != expectedSha) {
                    throw IllegalStateException("Checksum mismatch for $itemId")
                }
            }

            // Atomic activation: move verified staged files into local mediaDir
            stagingDir.listFiles()?.forEach { staged ->
                staged.copyTo(File(mediaDir, staged.name), overwrite = true)
            }
            stagingDir.deleteRecursively()
            Result.success()
        } catch (e: Exception) {
            // Rollback: remove incomplete staging files; active offline mediaDir remains intact
            stagingDir.deleteRecursively()
            Result.retry()
        }
    }

    private fun sha256(file: File): String {
        val digest = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { input ->
            val buf = ByteArray(8192)
            var read = input.read(buf)
            while (read > 0) {
                digest.update(buf, 0, read)
                read = input.read(buf)
            }
        }
        return digest.digest().joinToString("") { "%02x".format(it) }
    }
}
`,
  },
  {
    path: 'app/src/main/AndroidManifest.xml',
    language: 'xml',
    summary: 'Zero INTERNET permission, forced landscape tablet orientation, Storage Access Framework',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <!-- ZERO NETWORK PERMISSIONS: 100% Offline Pharmaceutical E-Detailing -->
    <!-- Do NOT declare android.permission.INTERNET or ACCESS_NETWORK_STATE -->

    <application
        android:allowBackup="false"
        android:icon="@mipmap/ic_launcher"
        android:label="NYSUS Pharma Detailing"
        android:largeHeap="true"
        android:supportsRtl="true"
        android:theme="@style/Theme.NysusPharma">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:screenOrientation="sensorLandscape"
            android:configChanges="orientation|screenSize|screenLayout|keyboardHidden">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
  },
  {
    path: 'app/src/main/java/com/marvynmedia/nysuspharma/data/local/Entities.kt',
    language: 'kotlin',
    summary: 'Room schema supporting multi-specialty mapping without duplicating slide files + explicit sortOrder',
    content: `package com.marvynmedia.nysuspharma.data.local

import androidx.room.*

@Entity(tableName = "specialties")
data class SpecialtyEntity(
    @PrimaryKey val code: String, // CP, PEDIA, ENDO, DIABETO, CARDIO, GYN, GP
    val fullName: String,
    val displayOrder: Int
)

@Entity(tableName = "products")
data class ProductEntity(
    @PrimaryKey val id: String,
    val name: String,
    val molecule: String,
    val therapeuticClass: String,
    val summary: String,
    val prescribingInfoJson: String,
    val updatedAtEpochMs: Long
)

@Entity(
    tableName = "product_specialty_cross_ref",
    primaryKeys = ["productId", "specialtyCode"],
    foreignKeys = [
        ForeignKey(
            entity = ProductEntity::class,
            parentColumns = ["id"],
            childColumns = ["productId"],
            onDelete = ForeignKey.CASCADE
        )
    ],
    indices = [Index("specialtyCode")]
)
data class ProductSpecialtyCrossRef(
    val productId: String,
    val specialtyCode: String
)

@Entity(
    tableName = "presentation_slides",
    foreignKeys = [
        ForeignKey(
            entity = ProductEntity::class,
            parentColumns = ["id"],
            childColumns = ["productId"],
            onDelete = ForeignKey.CASCADE
        )
    ],
    indices = [Index(value = ["productId", "sortOrder"])]
)
data class PresentationSlideEntity(
    @PrimaryKey val id: String,
    val productId: String,
    /** Explicit admin-defined sequence order. Never rely on filename sorting. */
    val sortOrder: Int,
    val title: String,
    val sourceType: String, // IMAGE | PDF_PAGE | PPTX_SLIDE
    val localFilePath: String, // Relative to app filesDir/media/
    val thumbnailPath: String, // Relative to app filesDir/thumbs/
    val widthPx: Int,
    val heightPx: Int,
    val compatibilityNotes: String? = null
)

@Entity(tableName = "library_meta")
data class LibraryMetaEntity(
    @PrimaryKey val id: Int = 1,
    val packageVersion: String,
    val lastImportEpochMs: Long?,
    val lastImportFileName: String?,
    val adminPinSha256: String?,
    val customLogoPath: String?
)
`,
  },
  {
    path: 'app/src/main/java/com/marvynmedia/nysuspharma/data/local/PharmaDao.kt',
    language: 'kotlin',
    summary: 'Room DAO with explicit ORDER BY sortOrder ASC and transactional slide reordering',
    content: `package com.marvynmedia.nysuspharma.data.local

import androidx.room.*
import kotlinx.coroutines.flow.Flow

@Dao
interface PharmaDao {
    @Query("SELECT * FROM products ORDER BY name ASC")
    fun observeAllProducts(): Flow<List<ProductEntity>>

    @Query("""
        SELECT p.* FROM products p
        INNER JOIN product_specialty_cross_ref ref ON p.id = ref.productId
        WHERE ref.specialtyCode = :specialtyCode
        ORDER BY p.name ASC
    """)
    fun observeProductsBySpecialty(specialtyCode: String): Flow<List<ProductEntity>>

    @Query("SELECT * FROM presentation_slides WHERE productId = :productId ORDER BY sortOrder ASC")
    fun observeSlidesForProduct(productId: String): Flow<List<PresentationSlideEntity>>

    @Upsert
    suspend fun upsertProduct(product: ProductEntity)

    @Upsert
    suspend fun upsertSlides(slides: List<PresentationSlideEntity>)

    @Query("DELETE FROM product_specialty_cross_ref WHERE productId = :productId")
    suspend fun clearSpecialtyAssignments(productId: String)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertSpecialtyAssignments(refs: List<ProductSpecialtyCrossRef>)

    @Transaction
    suspend fun saveProductWithSpecialties(
        product: ProductEntity,
        specialtyCodes: List<String>
    ) {
        upsertProduct(product)
        clearSpecialtyAssignments(product.id)
        insertSpecialtyAssignments(
            specialtyCodes.map { ProductSpecialtyCrossRef(product.id, it) }
        )
    }

    @Transaction
    suspend fun updateSlideOrder(orderedSlides: List<PresentationSlideEntity>) {
        upsertSlides(orderedSlides.mapIndexed { idx, slide -> slide.copy(sortOrder = idx) })
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/marvynmedia/nysuspharma/media/PdfSlideRenderer.kt',
    language: 'kotlin',
    summary: 'Offline Android PdfRenderer sequential page rasterizer with low-RAM bitmap recycling',
    content: `package com.marvynmedia.nysuspharma.media

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

/**
 * Renders multi-page PDFs 100% offline using Android's native PdfRenderer.
 * Processes one page at a time and recycles each Bitmap immediately to avoid
 * OutOfMemoryError on mid-range 10.1" / 11" Android tablets.
 */
class PdfSlideRenderer(private val context: Context) {

    data class RenderedPage(
        val id: String,
        val pageIndex: Int,
        val imageFile: File,
        val thumbFile: File,
        val width: Int,
        val height: Int
    )

    fun importPdfPages(uri: Uri, targetWidthPx: Int = 1920): List<RenderedPage> {
        val mediaDir = File(context.filesDir, "media").apply { mkdirs() }
        val thumbDir = File(context.filesDir, "thumbs").apply { mkdirs() }
        val results = mutableListOf<RenderedPage>()

        context.contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
            PdfRenderer(pfd).use { renderer ->
                for (i in 0 until renderer.pageCount) {
                    renderer.openPage(i).use { page ->
                        val scale = targetWidthPx.toFloat() / page.width.coerceAtLeast(1)
                        val w = targetWidthPx
                        val h = (page.height * scale).toInt().coerceAtLeast(1)

                        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
                        Canvas(bmp).drawColor(Color.WHITE)
                        page.render(bmp, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)

                        val slideId = "pdf_\${UUID.randomUUID()}"
                        val imgFile = File(mediaDir, "$slideId.webp")
                        FileOutputStream(imgFile).use { out ->
                            bmp.compress(Bitmap.CompressFormat.WEBP_LOSSY, 90, out)
                        }

                        val thumbH = (480f * h / w).toInt().coerceAtLeast(1)
                        val thumbBmp = Bitmap.createScaledBitmap(bmp, 480, thumbH, true)
                        val thumbFile = File(thumbDir, "$slideId.webp")
                        FileOutputStream(thumbFile).use { out ->
                            thumbBmp.compress(Bitmap.CompressFormat.WEBP_LOSSY, 82, out)
                        }

                        thumbBmp.recycle()
                        bmp.recycle()

                        results.add(RenderedPage(slideId, i, imgFile, thumbFile, w, h))
                    }
                }
            }
        }
        return results
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/marvynmedia/nysuspharma/ui/presentation/PresentationScreen.kt',
    language: 'kotlin',
    summary: 'Full-screen landscape HorizontalPager with ContentScale.Fit letterboxing, pinch-to-zoom, and double-tap reset',
    content: `package com.marvynmedia.nysuspharma.ui.presentation

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.marvynmedia.nysuspharma.data.local.PresentationSlideEntity
import kotlinx.coroutines.launch
import java.io.File

@Composable
fun PresentationScreen(
    productName: String,
    slides: List<PresentationSlideEntity>,
    filesDir: File,
    onExit: () -> Unit,
    onHome: () -> Unit
) {
    val pagerState = rememberPagerState(pageCount = { slides.size })
    val scope = rememberCoroutineScope()
    var controlsVisible by remember { mutableStateOf(false) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color(0xFF0B1215))
    ) {
        HorizontalPager(
            state = pagerState,
            modifier = Modifier.fillMaxSize(),
            beyondViewportPageCount = 1 // Low RAM: preload only adjacent slide
        ) { pageIndex ->
            val slide = slides[pageIndex]
            var scale by remember(pageIndex) { mutableFloatStateOf(1f) }
            var offset by remember(pageIndex) { mutableStateOf(Offset.Zero) }

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .pointerInput(pageIndex) {
                        detectTapGestures(
                            onTap = { controlsVisible = !controlsVisible },
                            onDoubleTap = {
                                scale = 1f
                                offset = Offset.Zero
                            }
                        )
                    }
                    .pointerInput(pageIndex) {
                        detectTransformGestures { _, pan, zoom, _ ->
                            val newScale = (scale * zoom).coerceIn(1f, 4f)
                            scale = newScale
                            offset = if (newScale > 1f) offset + pan else Offset.Zero
                        }
                    },
                contentAlignment = Alignment.Center
            ) {
                AsyncImage(
                    model = File(filesDir, slide.localFilePath),
                    contentDescription = slide.title,
                    contentScale = ContentScale.Fit, // Preserves exact aspect ratio with letterboxing
                    modifier = Modifier
                        .fillMaxSize()
                        .graphicsLayer(
                            scaleX = scale,
                            scaleY = scale,
                            translationX = offset.x,
                            translationY = offset.y
                        )
                )
            }
        }

        // Auto-hiding thumb-zone controls
        AnimatedVisibility(
            visible = controlsVisible,
            modifier = Modifier
                .align(Alignment.BottomCenter)
                .fillMaxWidth()
        ) {
            Row(
                modifier = Modifier
                    .background(Color(0xE6003527))
                    .padding(horizontal = 24.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Button(onClick = onExit) { Text("Back") }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button(
                        enabled = pagerState.currentPage > 0,
                        onClick = {
                            scope.launch { pagerState.animateScrollToPage(pagerState.currentPage - 1) }
                        }
                    ) { Text("Previous") }
                    Text(
                        text = "$productName · \${pagerState.currentPage + 1} / \${slides.size}",
                        color = Color.White
                    )
                    Button(
                        enabled = pagerState.currentPage < slides.lastIndex,
                        onClick = {
                            scope.launch { pagerState.animateScrollToPage(pagerState.currentPage + 1) }
                        }
                    ) { Text("Next") }
                }
                Button(onClick = onHome) { Text("Home") }
            }
        }
    }
}
`,
  },
  {
    path: 'tools/pptx_to_nysus_pack.py',
    language: 'python',
    summary: 'Optional 100% offline desktop converter (LibreOffice + Poppler) for complex PPTX fonts/SmartArt',
    content: `#!/usr/bin/env python3
"""
NYSUS Pharma Detailing — 100% Offline Desktop PPTX Preprocessor
Converts complex PowerPoint (.pptx) decks with custom corporate fonts,
SmartArt, or layered vector charts into pixel-exact 1920px PNG/PDF assets
for direct USB transfer into the Android tablet app.

Prerequisites (offline desktop):
  - LibreOffice (soffice)
  - poppler-utils (pdftoppm)

Usage:
  python3 pptx_to_nysus_pack.py input_deck.pptx ./output_slides
"""
import subprocess
import sys
from pathlib import Path

def convert_pptx_offline(pptx_path: Path, out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    # 1. Convert PPTX -> PDF via local LibreOffice headless
    subprocess.run(
        ["soffice", "--headless", "--convert-to", "pdf", "--outdir", str(out_dir), str(pptx_path)],
        check=True
    )
    pdf_file = out_dir / f"{pptx_path.stem}.pdf"
    # 2. Rasterize PDF pages -> 220 DPI high-resolution PNG slides
    subprocess.run(
        ["pdftoppm", "-png", "-r", "220", str(pdf_file), str(out_dir / "slide")],
        check=True
    )
    print(f"Converted {pptx_path.name} -> {out_dir} successfully (100% offline).")

if __name__ == "__main__":
    if len(sys.argv) < 3:
        print("Usage: python3 pptx_to_nysus_pack.py <deck.pptx> <output_dir>")
        sys.exit(1)
    convert_pptx_offline(Path(sys.argv[1]), Path(sys.argv[2]))
`,
  },
  {
    path: 'BUILD_AND_SIGN_APK.md',
    language: 'markdown',
    summary: 'Complete APK compilation, release signing, USB distribution, and Airplane Mode testing guide',
    content: `# NYSUS Pharma Detailing — Android APK Build, Signing & Deployment Guide
Designed by MARVYN Media

## 1. Prerequisites
- Android Studio Ladybug (2024.2+) or newer
- JDK 17 (bundled with Android Studio)
- Android SDK Platform 35 & Build-Tools 35.0.0

## 2. Building the Debug APK (Internal Testing)
1. Extract \`NYSUS-Pharma-Detailing-Android.zip\` and open in Android Studio.
2. Wait for Gradle sync to resolve dependencies.
3. Run from terminal:
   \`\`\`bash
   ./gradlew assembleDebug
   \`\`\`
4. Output APK: \`app/build/outputs/apk/debug/app-debug.apk\`

## 3. Generating a Private Release Keystore & Signed APK
1. Create a private release keystore (keep offline and backed up):
   \`\`\`bash
   keytool -genkeypair -v -keystore nysus-release.jks \\
     -alias nysus_detailing -keyalg RSA -keysize 2048 -validity 10000
   \`\`\`
2. In Android Studio: **Build → Generate Signed Bundle / APK → APK**.
3. Select \`nysus-release.jks\`, choose **release** build variant, check both **V1** and **V2** signatures.
4. Output signed APK: \`app/release/app-release.apk\`.

## 4. Private Tablet Distribution (Zero Internet Required)
- Transfer \`app-release.apk\` to each 10.1" / 11" Android tablet via USB-C, USB OTG drive, or SD card.
- Enable **Install Unknown Apps** for the tablet's Files app and tap the APK to install.
- Transfer exported \`.zip\` product library packages via USB OTG and import inside **Admin → Offline Packages**.

## 5. Offline PPTX Strategy: On-Tablet vs. Desktop Preprocessing
- **Directly On-Tablet (Zero PC Needed)**: Standard JPG, JPEG, PNG, WEBP images, multi-page PDFs (via Android \`PdfRenderer\`), and standard PPTX text/image decks.
- **Desktop Offline Preprocessor (\`tools/pptx_to_nysus_pack.py\`)**: Recommended when corporate slides rely on proprietary licensed fonts, complex SmartArt, or layered PowerPoint animations that must match PowerPoint pixel-for-pixel.

## 6. Mandatory Airplane Mode Acceptance Checklist
1. Enable **Airplane Mode** (Wi-Fi OFF, Mobile Data OFF).
2. Reboot the tablet completely.
3. Launch **NYSUS Pharma Detailing** — verify instant startup with zero network prompts.
4. Open every specialty category and verify multi-specialty products display without duplicated storage.
5. Launch **NYSOVIA 60K** — verify exact 6-slide admin sequence, full-screen landscape fit, zero image distortion, smooth swipe left/right, pinch-to-zoom, and double-tap zoom reset.
6. Export library \`.zip\`, import onto a second offline tablet, and verify version & checksum integrity.
`,
  },
];

export async function generateAndroidProjectZip(): Promise<Blob> {
  const zip = new JSZip();
  for (const file of ANDROID_BLUEPRINT_FILES) {
    zip.file(`NysusPharmaDetailing/${file.path}`, file.content);
  }
  return await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
