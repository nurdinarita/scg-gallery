const express = require("express");
const path = require("path");
const fs = require("fs");
const multer = require("multer");

const app = express();
const PORT = process.env.PORT || 3000;

const uploadDir = path.join(__dirname, "public", "assets", "uploads");

// Buat folder upload jika belum ada
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Pengaturan penyimpanan file
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    // Simpan ke folder upload
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    // Beri nama unik agar tidak bentrok
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1e9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  },
});

const upload = multer({ storage });

// Akses file
app.use(express.static(path.join(__dirname, "public")));
app.use("/assets", express.static(path.join(__dirname, "public/assets")));

// Halaman utama
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public/index.html"));
});

// Halaman Setting
app.get("/setting", (req, res) => {
  res.sendFile(path.join(__dirname, "public/setting.html"));
});

// Upload gambar
app.post("/api/upload", upload.array("photos"), (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ message: "Tidak ada file yang diunggah." });
  }

  res.json({
    message: "Berhasil mengunggah semua file gambar.",
  });
});

// Ambil gambar
app.get("/api/photos", (req, res) => {
  fs.readdir(uploadDir, (err, files) => {
    if (err) {
      return res.status(500).json({ message: "Gagal membaca folder upload." });
    }

    const imageFiles = files.filter((file) =>
      /\.(jpg|jpeg|png|gif|webp)$/i.test(file),
    );

    res.json(imageFiles);
  });
});

// Hapus gambar
app.delete("/api/photos/:filename", (req, res) => {
  const filename = req.params.filename;
  const targetPath = path.join(uploadDir, filename);

  fs.unlink(targetPath, (err) => {
    if (err) {
      return res.status(500).json({ message: "Gagal menghapus file." });
    }

    res.json({ message: "Foto berhasil dihapus." });
  });
});

// Jalankan server
app.listen(PORT, () => {
  console.log(`==================================================`);
  console.log(`SCG Gallery`);
  console.log(`Galeri Utama: http://localhost:${PORT}`);
  console.log(`Halaman Admin: http://localhost:${PORT}/setting`);
  console.log(`==================================================`);
});
