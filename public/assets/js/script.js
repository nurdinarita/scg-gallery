document.addEventListener("DOMContentLoaded", () => {
  // Inisialisasi
  const container = document.body;
  const scene = new THREE.Scene();

  const camera = new THREE.PerspectiveCamera(
    55,
    window.innerWidth / window.innerHeight,
    0.1,
    1000,
  );
  camera.position.set(0, 0, 35);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const oldCanvas = document.getElementById("photo-stream-canvas");
  if (oldCanvas) oldCanvas.remove();

  renderer.domElement.id = "photo-stream-canvas";
  renderer.domElement.style.position = "fixed";
  renderer.domElement.style.top = "0";
  renderer.domElement.style.left = "0";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.zIndex = "1";
  container.appendChild(renderer.domElement);

  // Configurasi
  const CONFIG = {
    totalPhotos: 32,
    horizontalGap: 0.38,
    borderColor: 0xd4af37,
    borderThickness: 0.4,
    angularSpeed: 0.002,

    radius: 34,
    startAngle: -Math.PI * 0.5,
    endAngle: Math.PI * 0.5,
    maxSerongRadian: (45 * Math.PI) / 180,

    topSterile: 0.2,
    bottomSterile: 0.1,
    randomXOffset: 2,
    randomYOffset: 3,

    targetZoomWidth: 10.0,
  };

  const frustumHeight =
    2 * Math.tan((camera.fov * Math.PI) / 180 / 2) * camera.position.z;
  const minYArea = -frustumHeight / 2;
  const usableHeight =
    frustumHeight * (1 - (CONFIG.topSterile + CONFIG.bottomSterile));
  const innerMinY = minYArea + frustumHeight * CONFIG.bottomSterile;

  let photos = [];
  let currentServerPhotos = [];
  let zoomedPhoto = null;
  let zoomTimeout = null;

  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2();
  const galleryChannel = new BroadcastChannel("scg_gallery_sync");
  const textureLoader = new THREE.TextureLoader();

  //  Membuat border emas di foto
  function createPhotoMesh(index, texture) {
    const layerId = index % 4;

    let baseWidth = 8.5;
    let baseHeight = 5.3;
    let zDepthOffset = 0;
    let maxLayerOpacity = 1.0;
    let brightnessColor = 0xffffff;

    // Konfigurasi Dimensi & Kedalaman
    if (layerId === 0) {
      baseWidth = 8.0;
      baseHeight = 5.0;
      zDepthOffset = -4;
      maxLayerOpacity = 0.8;
      brightnessColor = 0xdddddd;
    } else if (layerId === 1) {
      baseWidth = 9.2;
      baseHeight = 5.75;
      zDepthOffset = 0;
      maxLayerOpacity = 0.9;
      brightnessColor = 0xeeeeee;
    } else if (layerId === 2) {
      baseWidth = 10.5;
      baseHeight = 6.56;
      zDepthOffset = 4;
      maxLayerOpacity = 1.0;
      brightnessColor = 0xffffff;
    } else if (layerId === 3) {
      baseWidth = 9.2;
      baseHeight = 5.75;
      zDepthOffset = 0;
      maxLayerOpacity = 0.9;
      brightnessColor = 0xeeeeee;
    }

    const group = new THREE.Group();

    // Border emas kotak
    const borderGeo = new THREE.PlaneGeometry(
      baseWidth + CONFIG.borderThickness,
      baseHeight + CONFIG.borderThickness,
    );
    const borderMat = new THREE.MeshBasicMaterial({
      color: CONFIG.borderColor,
      side: THREE.FrontSide,
      transparent: true,
      opacity: maxLayerOpacity,
    });
    const borderMesh = new THREE.Mesh(borderGeo, borderMat);
    group.add(borderMesh);

    // Foto kotak
    const photoGeo = new THREE.PlaneGeometry(baseWidth, baseHeight);
    const photoMat = new THREE.MeshBasicMaterial({
      map: texture,
      color: brightnessColor,
      side: THREE.FrontSide,
      transparent: true,
      opacity: maxLayerOpacity,
    });
    const photoMesh = new THREE.Mesh(photoGeo, photoMat);
    photoMesh.position.z = 0.03;
    group.add(photoMesh);

    // Posisi vertikal (Y) berdasarkan layerId
    const sectionHeight = usableHeight / 4;
    const visualRowIndex = 3 - layerId;
    let centerSectionY =
      innerMinY + visualRowIndex * sectionHeight + sectionHeight / 2;

    // Penyesuaian posisi vertikal berdasarkan layerId
    if (layerId === 1) centerSectionY += baseHeight * 0.1;
    else if (layerId === 2) centerSectionY += baseHeight * 0.1;
    else if (layerId === 3) centerSectionY += baseHeight * 0.1;

    const randomY = (Math.random() * 2 - 1) * CONFIG.randomYOffset;
    group.position.y = centerSectionY + randomY;

    const randomXShift = (Math.random() * 2 - 1) * CONFIG.randomXOffset;
    const itemIndexInLayer = Math.floor(index / 4);

    const angleOffset =
      CONFIG.startAngle +
      itemIndexInLayer * CONFIG.horizontalGap +
      randomXShift * 0.04;

    // Posisi horizontal (X) dan kedalaman (Z) berdasarkan sudut
    const initX = -Math.sin(angleOffset) * CONFIG.radius;
    const initZ =
      -Math.cos(angleOffset) * CONFIG.radius +
      CONFIG.radius * 0.4 +
      zDepthOffset;
    group.position.x = initX;
    group.position.z = initZ;

    scene.add(group);

    const scaleFactorNeeded = CONFIG.targetZoomWidth / baseWidth;

    return {
      group: group,
      photoMesh: photoMesh,
      borderMesh: borderMesh,
      layerId: layerId,
      angle: angleOffset,
      baseY: group.position.y,
      zDepthOffset: zDepthOffset,
      maxLayerOpacity: maxLayerOpacity,
      baseWidth: baseWidth,
      scaleFactorNeeded: scaleFactorNeeded,
      isZoomed: false,
    };
  }

  // Memuat dan inisialisasi galeri
  async function loadAndInitGallery(isUpdate = false) {
    try {
      let finalSources = [];
      try {
        const res = await fetch("/api/photos");
        currentServerPhotos = await res.json();

        if (!currentServerPhotos || currentServerPhotos.length === 0) {
          finalSources = ["/assets/images/Frame Photo.png"];
        } else {
          finalSources = currentServerPhotos.map(
            (filename) => `/assets/uploads/${filename}`,
          );
        }
      } catch (e) {
        finalSources = ["/assets/images/Frame Photo.png"];
      }

      if (isUpdate) {
        photos.forEach((p, idx) => {
          const srcData = finalSources[idx % finalSources.length];
          textureLoader.load(srcData, (tex) => {
            p.photoMesh.material.map = tex;
            p.photoMesh.material.needsUpdate = true;
          });
        });
        return;
      }

      photos.forEach((p) => scene.remove(p.group));
      photos = [];

      for (let i = 0; i < CONFIG.totalPhotos; i++) {
        const srcData = finalSources[i % finalSources.length];
        const texture = textureLoader.load(
          srcData,
          undefined,
          undefined,
          () => {},
        );
        photos.push(createPhotoMesh(i, texture));
      }
    } catch (err) {
      console.error("Gagal memuat galeri:", err);
    }
  }

  // Animasi
  function animate() {
    requestAnimationFrame(animate);

    //Cek apakah ada foto global yang sedang di-zoom
    const isGalleryFrozen = zoomedPhoto !== null;

    photos.forEach((p, index) => {
      if (!p.isZoomed) {
        // Jika galeri sedang di-zoom, hentikan pergerakan foto
        if (isGalleryFrozen) {
          return;
        }

        const speedMultiplier =
          p.layerId === 2 ? 1.15 : p.layerId === 0 ? 0.85 : 1.0;

        // Ditambah (+) agar mengalir dari Kanan ke Kiri layar
        p.angle += CONFIG.angularSpeed * speedMultiplier;

        // Jika sudut melewati batas akhir, reset ke sisi kanan layar
        if (p.angle > CONFIG.endAngle) {
          const sameLayerAngles = photos
            .filter((photo) => photo.layerId === p.layerId && photo !== p)
            .map((photo) => photo.angle);

          const minAngleInLayer =
            sameLayerAngles.length > 0
              ? Math.min(...sameLayerAngles)
              : CONFIG.startAngle;

          // Reset sudut kembali mengantre ke sisi paling Kanan layar
          p.angle = minAngleInLayer - CONFIG.horizontalGap;

          // Reset posisi foto
          const resetX = -Math.sin(p.angle) * CONFIG.radius;
          const resetZ =
            -Math.cos(p.angle) * CONFIG.radius +
            CONFIG.radius * 0.4 +
            p.zDepthOffset;
          p.group.position.x = resetX;
          p.group.position.z = resetZ;

          if (currentServerPhotos && currentServerPhotos.length > 0) {
            const newImgSrc = `/assets/uploads/${currentServerPhotos[index % currentServerPhotos.length]}`;
            textureLoader.load(newImgSrc, (tex) => {
              p.photoMesh.material.map = tex;
              p.photoMesh.material.needsUpdate = true;
            });
          }
        }

        // Perhitungan posisi baru berdasarkan sudut
        const targetX = -Math.sin(p.angle) * CONFIG.radius;
        const targetZ =
          -Math.cos(p.angle) * CONFIG.radius +
          CONFIG.radius * 0.4 +
          p.zDepthOffset;

        p.group.position.x += (targetX - p.group.position.x) * 0.08;
        p.group.position.z += (targetZ - p.group.position.z) * 0.08;
        p.group.position.y += (p.baseY - p.group.position.y) * 0.08;

        // Rotasi serong dinamis mengikuti kelengkungan
        const progressRatio = targetX / CONFIG.radius;
        const targetRotY = -progressRatio * CONFIG.maxSerongRadian;
        p.group.rotation.y += (targetRotY - p.group.rotation.y) * 0.08;
        p.group.rotation.x += (0 - p.group.rotation.x) * 0.08;
        p.group.rotation.z += (0 - p.group.rotation.z) * 0.08;

        p.group.scale.set(
          p.group.scale.x + (1 - p.group.scale.x) * 0.08,
          p.group.scale.y + (1 - p.group.scale.y) * 0.08,
          1,
        );

        const edgeFade = Math.cos(p.angle);
        const finalOpacity = Math.max(0.0, edgeFade * 1.8) * p.maxLayerOpacity;
        p.photoMesh.material.opacity = finalOpacity;
        p.borderMesh.material.opacity = finalOpacity;
      } else {
        // diam jika foto sedang di-zoom
        p.group.position.x += (0 - p.group.position.x) * 0.1;
        p.group.position.y += (0 - p.group.position.y) * 0.1;
        p.group.position.z += (22 - p.group.position.z) * 0.1;

        p.group.rotation.x += (0 - p.group.rotation.x) * 0.1;
        p.group.rotation.y += (0 - p.group.rotation.y) * 0.1;
        p.group.rotation.z += (0 - p.group.rotation.z) * 0.1;

        p.group.scale.x += (p.scaleFactorNeeded - p.group.scale.x) * 0.1;
        p.group.scale.y += (p.scaleFactorNeeded - p.group.scale.y) * 0.1;

        p.photoMesh.material.opacity = 1.0;
        p.borderMesh.material.opacity = 1.0;
      }
    });

    renderer.render(scene, camera);
  }

  loadAndInitGallery().then(() => {
    animate();
  });

  galleryChannel.onmessage = (event) => {
    if (event.data && event.data.action === "REFRESH_GALLERY") {
      loadAndInitGallery(true);
    }
  };

  // Klik untuk Zoom foto
  window.addEventListener("click", (event) => {
    mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

    raycaster.setFromCamera(mouse, camera);

    if (zoomedPhoto) {
      clearTimeout(zoomTimeout);
      zoomedPhoto.isZoomed = false;
      zoomedPhoto = null;
      document.body.classList.remove("has-zoom-active");
      return;
    }

    const childrenMeshes = [];
    photos.forEach((p) => {
      childrenMeshes.push(p.photoMesh);
      childrenMeshes.push(p.borderMesh);
    });

    const intersects = raycaster.intersectObjects(childrenMeshes);

    if (intersects.length > 0) {
      const hitMesh = intersects[0].object;
      const targetPhoto = photos.find(
        (p) => p.photoMesh === hitMesh || p.borderMesh === hitMesh,
      );

      if (targetPhoto) {
        targetPhoto.isZoomed = true;
        zoomedPhoto = targetPhoto;
        document.body.classList.add("has-zoom-active");

        zoomTimeout = setTimeout(() => {
          if (zoomedPhoto) {
            zoomedPhoto.isZoomed = false;
            zoomedPhoto = null;
            document.body.classList.remove("has-zoom-active");
          }
        }, 4000);
      }
    }
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });
});
