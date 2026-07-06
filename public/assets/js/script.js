document.addEventListener("DOMContentLoaded", () => {
  const canvas = document.getElementById("photo-stream-canvas");
  const ctx = canvas.getContext("2d");

  // ============================================================
  // REGULASI UKURAN CANVAS RESPONSIF
  // ============================================================
  function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);

  // ============================================================
  // CONFIGURATION ARUS MEMORI KONSISTEN (ANTI-GLITCH)
  // ============================================================
  const CONFIG = {
    totalPhotos: 24, // Total foto aktif di layar
    horizontalGap: 110, // Jarak renggang horizontal antar foto agar rapi
    borderColor: "#D4AF37", // Warna border emas premium

    trailFrequency: 0.0015, // Kelembutan kelokan gelombang energi jalur emas
    trailAmplitude: 35, // Tinggi ayunan gelombang emas

    // 3 LAPISAN BARIS (LANE) SEKALIGUS BERPERAN SEBAGAI LAYER KEDALAMAN
    layers: [
      {
        id: 0,
        name: "Baris 1 (Atas - Sedang)",
        depthScale: 0.95, // Ukuran Sedang
        speedMultiplier: 0.75, // Kecepatan konstan lapisan atas
        opacity: 0.6,
      },
      {
        id: 1,
        name: "Baris 2 (Tengah - Besar)",
        depthScale: 1.35, // Ukuran Besar (Fokus Utama)
        speedMultiplier: 1.1, // Kecepatan lapisan tengah
        opacity: 0.9,
      },
      {
        id: 2,
        name: "Baris 3 (Bawah - Sedang)",
        depthScale: 1.05, // Ukuran Sedang-Besar
        speedMultiplier: 0.9, // Kecepatan lapisan bawah
        opacity: 0.75,
      },
    ],
  };

  let photos = [];
  let currentServerPhotos = [];
  let zoomedPhoto = null;
  let zoomTimeout = null;

  const galleryChannel = new BroadcastChannel("scg_gallery_sync");

  // ============================================================
  // FUNGSI PEMBUAT OBJEK FOTO INDIVIDUAL (DENGAN KUNCI POSISI FIXED)
  // ============================================================
  function createPhoto(index, imgElement, isInitial = false) {
    const layerId = index % CONFIG.layers.length;
    const layerCfg = CONFIG.layers[layerId];

    const baseWidth = 160;
    const baseHeight = 100;

    // Batas area steril tengah (20% atas, 20% bawah)
    const minY = canvas.height * 0.2;
    const maxY = canvas.height * 0.8;
    const availableHeight = maxY - minY;

    // Kunci posisi Y berdasarkan barisnya agar tidak melompat acak saat loop
    const rowHeight = availableHeight / 3;
    const baseYPosition = minY + layerId * rowHeight + rowHeight / 4;

    let startX;
    if (isInitial) {
      const spacing = (canvas.width + 800) / CONFIG.totalPhotos;
      startX = index * spacing - 100;
    } else {
      const rightmostX = getRightmostX();
      startX = Math.max(canvas.width + 200, rightmostX + CONFIG.horizontalGap);
    }

    const staticAngle = ((Math.random() * 8 - 4) * Math.PI) / 180;

    return {
      img: imgElement,
      layerId: layerId,
      progressX: startX,
      baseY: baseYPosition,
      baseW: baseWidth,
      baseH: baseHeight,
      targetAngle: staticAngle,

      currentRenderX: startX,
      currentRenderY: baseYPosition,
      currentRenderW: baseWidth * layerCfg.depthScale,
      currentRenderH: baseHeight * layerCfg.depthScale,
      currentRenderAngle: staticAngle,
      isZoomed: false,
    };
  }

  function getRightmostX() {
    if (photos.length === 0) return canvas.width;
    return Math.max(...photos.map((p) => p.progressX));
  }

  // ============================================================
  // LOAD DATABASE GAMBAR VIA API
  // ============================================================
  async function loadAndInitGallery(isUpdate = false) {
    try {
      const res = await fetch("/api/photos");
      const storedData = await res.json();
      currentServerPhotos = storedData;

      let finalSources = [];
      if (!currentServerPhotos || currentServerPhotos.length === 0) {
        finalSources = ["/assets/images/Frame Photo.png"];
      } else {
        finalSources = currentServerPhotos.map(
          (filename) => `/assets/uploads/${filename}`,
        );
      }

      if (isUpdate) {
        photos.forEach((p, idx) => {
          const srcData = finalSources[idx % finalSources.length];
          const img = new Image();
          img.src = srcData;
          img.onload = () => {
            p.img = img;
          };
        });
        return;
      }

      let loadedCount = 0;
      const imageElements = [];

      for (let i = 0; i < CONFIG.totalPhotos; i++) {
        const srcData = finalSources[i % finalSources.length];
        const img = new Image();
        img.src = srcData;
        imageElements.push(img);

        img.onload = () => {
          loadedCount++;
          if (loadedCount === CONFIG.totalPhotos) {
            photos = [];
            for (let j = 0; j < CONFIG.totalPhotos; j++) {
              photos.push(createPhoto(j, imageElements[j], true));
            }
            animate();
          }
        };

        img.onerror = () => {
          loadedCount++;
          if (loadedCount === CONFIG.totalPhotos) animate();
        };

        if (img.complete) img.onload();
      }
    } catch (err) {
      console.error("Gagal memuat Arus Memori Foto:", err);
    }
  }

  // ============================================================
  // FUNGSI MENGGAMBAR JALUR CAHAYA EMAS (GOLDEN LIGHT TRAIL)
  // ============================================================
  function drawGoldenLightTrail() {
    ctx.save();
    ctx.beginPath();

    const centerY = canvas.height * 0.2 + (canvas.height * 0.6) / 2;

    for (let x = 0; x <= canvas.width + 200; x += 10) {
      const waveOffset =
        Math.sin(x * CONFIG.trailFrequency) * CONFIG.trailAmplitude;
      const y = centerY + waveOffset;

      if (x === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    }

    ctx.strokeStyle = "rgba(212, 175, 55, 0.30)";
    ctx.lineWidth = 5;
    ctx.shadowColor = CONFIG.borderColor;
    ctx.shadowBlur = 15;
    ctx.stroke();

    ctx.strokeStyle = "#FFF5CC";
    ctx.lineWidth = 1.2;
    ctx.shadowBlur = 0;
    ctx.stroke();

    ctx.restore();
  }

  // ============================================================
  // LOGIKA UTAMA ANIMASI CANVAS (60 FPS)
  // ============================================================
  function animate() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (!zoomedPhoto) {
      drawGoldenLightTrail();
    }

    // 🌟 SELESAI: Render pakai array duplikat agar urutan klik array asli tidak rusak
    const renderQueue = [...photos].sort((a, b) => {
      if (a.isZoomed) return 1;
      if (b.isZoomed) return -1;
      return a.layerId === 1 ? 1 : b.layerId === 1 ? -1 : a.layerId - b.layerId;
    });

    const centerX = canvas.width / 2;

    renderQueue.forEach((p) => {
      const index = photos.indexOf(p);
      const layerCfg = CONFIG.layers[p.layerId];
      const waveOffset =
        Math.sin(p.progressX * CONFIG.trailFrequency) * CONFIG.trailAmplitude;

      let targetW = p.baseW * layerCfg.depthScale;
      let targetH = p.baseH * layerCfg.depthScale;
      let targetX = p.progressX;
      let targetY = p.baseY + waveOffset;
      let targetAngle = p.targetAngle;

      if (!p.isZoomed) {
        const distanceToCenter = Math.abs(p.progressX + targetW / 2 - centerX);
        const focusThreshold = canvas.width * 0.2;

        if (distanceToCenter < focusThreshold) {
          const focusFactor = 1 - distanceToCenter / focusThreshold;
          targetW *= 1 + 0.15 * focusFactor;
          targetH *= 1 + 0.15 * focusFactor;
        }
      }

      if (!p.isZoomed) {
        p.progressX -= 0.85 * layerCfg.speedMultiplier;

        if (p.progressX + targetW < -200) {
          const rightmostX = getRightmostX();
          const resetX = Math.max(
            canvas.width + 100,
            rightmostX + CONFIG.horizontalGap,
          );

          p.progressX = resetX;
          p.currentRenderX = resetX;

          if (currentServerPhotos.length > 0) {
            const newImgSrc = `/assets/uploads/${currentServerPhotos[index % currentServerPhotos.length]}`;
            if (p.img.src !== window.location.origin + newImgSrc) {
              const freshImg = new Image();
              freshImg.src = newImgSrc;
              freshImg.onload = () => {
                p.img = freshImg;
              };
            }
          }
        }
      } else {
        targetW = canvas.width * 0.35;
        targetH = targetW * 0.625;
        targetX = (canvas.width - targetW) / 2;
        targetY = (canvas.height - targetH) / 2;
        targetAngle = 0;
      }

      p.currentRenderX += (targetX - p.currentRenderX) * 0.08;
      p.currentRenderY += (targetY - p.currentRenderY) * 0.08;
      p.currentRenderW += (targetW - p.currentRenderW) * 0.08;
      p.currentRenderH += (targetH - p.currentRenderH) * 0.08;
      p.currentRenderAngle += (targetAngle - p.currentRenderAngle) * 0.08;

      ctx.save();

      if (zoomedPhoto) {
        ctx.globalAlpha = p.isZoomed ? 1.0 : 0.25;
      } else {
        ctx.globalAlpha = layerCfg.opacity;
      }

      ctx.filter = "none";

      ctx.shadowColor = CONFIG.borderColor;
      ctx.shadowBlur = p.isZoomed ? 35 : 8 * layerCfg.depthScale;
      ctx.shadowOffsetY = p.isZoomed ? 12 : 4;

      ctx.translate(
        p.currentRenderX + p.currentRenderW / 2,
        p.currentRenderY + p.currentRenderH / 2,
      );
      ctx.rotate(p.currentRenderAngle);

      const radius = 10;
      ctx.beginPath();
      ctx.moveTo(-p.currentRenderW / 2 + radius, -p.currentRenderH / 2);
      ctx.lineTo(p.currentRenderW / 2 - radius, -p.currentRenderH / 2);
      ctx.quadraticCurveTo(
        p.currentRenderW / 2,
        -p.currentRenderH / 2,
        p.currentRenderW / 2,
        -p.currentRenderH / 2 + radius,
      );
      ctx.lineTo(p.currentRenderW / 2, p.currentRenderH / 2 - radius);
      ctx.quadraticCurveTo(
        p.currentRenderW / 2,
        p.currentRenderH / 2,
        p.currentRenderW / 2 - radius,
        p.currentRenderH / 2,
      );
      ctx.lineTo(-p.currentRenderW / 2 + radius, p.currentRenderH / 2);
      ctx.quadraticCurveTo(
        -p.currentRenderW / 2,
        p.currentRenderH / 2,
        -p.currentRenderW / 2,
        p.currentRenderH / 2 - radius,
      );
      ctx.lineTo(-p.currentRenderW / 2, -p.currentRenderH / 2 + radius);
      ctx.quadraticCurveTo(
        -p.currentRenderW / 2,
        -p.currentRenderH / 2,
        -p.currentRenderW / 2 + radius,
        -p.currentRenderH / 2,
      );
      ctx.closePath();
      ctx.clip();

      if (p.img && p.img.complete) {
        ctx.drawImage(
          p.img,
          -p.currentRenderW / 2,
          -p.currentRenderH / 2,
          p.currentRenderW,
          p.currentRenderH,
        );
      }

      const reflection = ctx.createLinearGradient(
        -p.currentRenderW / 2,
        -p.currentRenderH / 2,
        p.currentRenderW / 2,
        p.currentRenderH / 2,
      );
      reflection.addColorStop(0, "rgba(255, 255, 255, 0.18)");
      reflection.addColorStop(0.3, "rgba(255, 255, 255, 0.04)");
      reflection.addColorStop(0.5, "rgba(255, 255, 255, 0.00)");
      ctx.fillStyle = reflection;
      ctx.fillRect(
        -p.currentRenderW / 2,
        -p.currentRenderH / 2,
        p.currentRenderW,
        p.currentRenderH,
      );

      ctx.restore();
      ctx.save();
      ctx.globalAlpha = zoomedPhoto
        ? p.isZoomed
          ? 1.0
          : 0.25
        : layerCfg.opacity;
      ctx.translate(
        p.currentRenderX + p.currentRenderW / 2,
        p.currentRenderY + p.currentRenderH / 2,
      );
      ctx.rotate(p.currentRenderAngle);

      ctx.strokeStyle = CONFIG.borderColor;
      ctx.lineWidth = p.isZoomed ? 3.5 : 1.5;
      ctx.beginPath();
      ctx.moveTo(-p.currentRenderW / 2 + radius, -p.currentRenderH / 2);
      ctx.lineTo(p.currentRenderW / 2 - radius, -p.currentRenderH / 2);
      ctx.quadraticCurveTo(
        p.currentRenderW / 2,
        -p.currentRenderH / 2,
        p.currentRenderW / 2,
        -p.currentRenderH / 2 + radius,
      );
      ctx.lineTo(p.currentRenderW / 2, p.currentRenderH / 2 - radius);
      ctx.quadraticCurveTo(
        p.currentRenderW / 2,
        p.currentRenderH / 2,
        p.currentRenderW / 2 - radius,
        p.currentRenderH / 2,
      );
      ctx.lineTo(-p.currentRenderW / 2 + radius, p.currentRenderH / 2);
      ctx.quadraticCurveTo(
        -p.currentRenderW / 2,
        p.currentRenderH / 2,
        -p.currentRenderW / 2,
        p.currentRenderH / 2 - radius,
      );
      ctx.lineTo(-p.currentRenderW / 2, -p.currentRenderH / 2 + radius);
      ctx.quadraticCurveTo(
        -p.currentRenderW / 2,
        -p.currentRenderH / 2,
        -p.currentRenderW / 2 + radius,
        -p.currentRenderH / 2,
      );
      ctx.closePath();
      ctx.stroke();

      ctx.restore();
    });

    requestAnimationFrame(animate);
  }

  loadAndInitGallery();

  galleryChannel.onmessage = (event) => {
    if (event.data && event.data.action === "REFRESH_GALLERY") {
      loadAndInitGallery(true);
    }
  };

  // ============================================================
  // EVENT DETEKSI KLIK (SINKRON DI SEMUA BARIS)
  // ============================================================
  canvas.addEventListener("click", (event) => {
    const rect = canvas.getBoundingClientRect();
    const clickX = event.clientX - rect.left;
    const clickY = event.clientY - rect.top;

    if (zoomedPhoto) {
      clearTimeout(zoomTimeout);
      zoomedPhoto.isZoomed = false;
      zoomedPhoto = null;
      document.body.classList.remove("has-zoom-active");
      return;
    }

    // Pengecekan koordinat klik menggunakan array asli yang urutannya statis
    for (let i = photos.length - 1; i >= 0; i--) {
      const p = photos[i];

      if (
        clickX >= p.currentRenderX &&
        clickX <= p.currentRenderX + p.currentRenderW &&
        clickY >= p.currentRenderY &&
        clickY <= p.currentRenderY + p.currentRenderH
      ) {
        p.isZoomed = true;
        zoomedPhoto = p;
        document.body.classList.add("has-zoom-active");

        zoomTimeout = setTimeout(() => {
          if (zoomedPhoto) {
            zoomedPhoto.isZoomed = false;
            zoomedPhoto = null;
            document.body.classList.remove("has-zoom-active");
          }
        }, 4000);

        break;
      }
    }
  });
});
