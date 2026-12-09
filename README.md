# Nemu

Satu arahan, satu tugasan yang jelas. Tampal mesej kerja dan Nemu pecahkan jadi tugasan sebenar, tanpa mencipta tarikh, masa atau pautan yang tidak anda sebut.

Aplikasi web progresif (PWA) tanpa langkah binaan. Berfungsi luar talian, dan data disimpan dalam peranti anda. Sync awan ialah pilihan.

## Ciri-ciri

### Faham teks
Tampal mesej seperti ini:
```
Dear MPs,
Moving forward, please submit the daily sales update at 2:00 PM, 6:00 PM and 10:00 PM (EOD).
Please refer to the Daily Sales Record.
```

Nemu hasilkan tiga tugasan berasingan (`Submit the sales update · 2:00 PM` dan seterusnya), mengesan ulangan harian, dan menyimpan ayat rujukan sebagai ringkasan. Ucapan seperti "Dear MPs" tidak pernah jadi tajuk tugasan. Butang **Cuba contoh** mengisi kotak teks dengan mesej ini. **Ctrl / ⌘ + Enter** menjalankan **Faham teks ini**.

### Nemu tidak meneka
- "next week" → tarikh kekal kosong, dengan amaran
- Tarikh tanpa jam → Nemu memberitahu
- `12/11` → Nemu minta pengesahan (boleh jadi dua tarikh)
- Tiada apa disimpan sebelum anda tekan Simpan

### Hari Ini dan Tugasan
- Tugasan lewat diasingkan di atas, kemudian tindakan hari ini dan yang akan datang
- Metrik: Jumlah, Belum siap, Siap, Hari ini, Lewat
- Carian dan penapis (Belum siap, Siap, Semua)
- Senarai semak setiap tugasan, ulangan (harian hingga tahunan), keutamaan automatik, pemilik
- Muat turun `.ics` untuk kalendar, dan penggera 0 hingga 1440 minit sebelum

### Tarikh Penting
- Kiraan hari untuk hari jadi, ulang tahun, tarikh akhir, cuti, acara dan lain-lain
- Foto latar dengan potong, kedudukan dan zum, atau pilihan warna gradien
- Empat saiz kad (S, M, L, XL) dan pilihan ulang setiap tahun

### Tetapan
- Bahasa Melayu atau English
- Tema Gelap, Cerah atau Auto. Auto kini dipaparkan sebagai tema gelap.
- Sandaran: muat turun dan pulihkan fail `.json`, padam tugasan siap

## Sandaran automatik

Berfungsi tanpa sebarang tetapan dan tanpa kunci API.

- Setiap 3 saat Nemu semak sama ada data berubah. Jika berubah, satu salinan disimpan dalam `localStorage` sebagai `nemu_autobackup_YYYYMMDD_HHMMSS`.
- 10 salinan terkini disimpan. Saiz salinan dihadkan supaya data utama (`nemu.v1`) sentiasa ada ruang. Jika ruang peranti hampir penuh, salinan dijeda dan Tetapan memaparkan amaran.
- **Tetapan → Data → Sandaran automatik** menunjukkan status dan bilangan salinan. Butang **Muat turun** menyimpan `nemu_backup_YYYYMMDD_HHMMSS.json`, yang boleh dipulihkan melalui **Pulihkan dari sandaran**.

## Sync Supabase dan e-mel Brevo (pilihan)

`supabase.js` dan `brevo.js` membaca tetapan daripada `import.meta.env`. Nilai ini hanya wujud apabila projek dibina dengan alat seperti Vite. Tanpa langkah binaan (contohnya di GitHub Pages), sync dan e-mel dimatikan secara automatik, dan aplikasi masih berfungsi sepenuhnya dengan sandaran automatik.

Untuk menghidupkannya dengan Vite:

1. Salin templat: `cp .env.example .env`
2. Isi `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` dari papan pemuka Supabase.
3. Jalankan `supabase.sql` dalam Supabase SQL Editor. Ia mencipta jadual `nemu_snapshots` dengan Row Level Security, jadi setiap pengguna hanya boleh membaca data sendiri.

**Keselamatan**
- `.env` sudah dihalang oleh `.gitignore`. Jangan sekali-kali commit kunci sebenar.
- Vite memasukkan nilai `VITE_` yang digunakan ke dalam fail JavaScript yang boleh dibaca sesiapa. Kunci anon Supabase memang direka untuk didedahkan (dengan RLS). Kunci API Brevo pula memberi akses penuh kepada akaun e-mel, jadi jangan masukkannya dalam binaan yang diterbitkan.
- Jika kunci tertolak ke GitHub, tukar (rotate) kunci itu segera di papan pemuka Supabase atau Brevo.

## Jalankan secara tempatan

Modul ES memerlukan pelayan HTTP. Membuka `index.html` terus dari folder tidak akan berfungsi.

```bash
npm start            # guna python3 -m http.server 8000
```

Tiada Python? Guna mana-mana pelayan fail statik, contohnya sambungan Live Server dalam VS Code. Kemudian buka http://localhost:8000

## Terbitkan ke GitHub Pages

```bash
git init
git add .
git commit -m "Nemu"
git branch -M main
git remote add origin https://github.com/NAMA-ANDA/nemu.git
git push -u origin main
```

Dalam repositori: **Settings → Pages → Source: Deploy from a branch → Branch: main / (root) → Save**. Selepas lebih kurang seminit, aplikasi tersedia di `https://NAMA-ANDA.github.io/nemu/`.

Service worker (`sw.js`) mengambil versi terbaru dari rangkaian dahulu, jadi kemas kini terus kelihatan selepas muat semula.

## Ujian

```bash
npm test
```

25 ujian: 21 untuk enjin pemahaman teks (`interpreter.test.mjs`: tarikh dan masa, tarikh kabur, mesej berperingkat, kata kerja berbilang, Bahasa Melayu, `.ics`) dan 4 untuk pengiraan potong foto (`crop.test.mjs`). `npm run test:parser` hanya menjalankan ujian enjin.

## Struktur projek

```
Nemu/
├── index.html              # Aplikasi satu halaman
├── app.js                  # Paparan dan pengendali acara
├── interpreter.js          # Enjin pemahaman teks
├── store.js                # Simpanan localStorage dengan migrasi
├── i18n.js                 # Terjemahan ms / en
├── icons.js                # Ikon SVG
├── crop.js                 # Pemotong foto untuk Tarikh Penting
├── autobackup.js           # Sandaran automatik setiap 3 saat
├── supabase.js             # Sync awan (pilihan)
├── brevo.js                # E-mel pengesahan (pilihan)
├── supabase.sql            # Jadual dan polisi RLS untuk Supabase
├── styles.css              # Reka bentuk
├── sw.js                   # Service worker (luar talian)
├── manifest.webmanifest    # Manifest PWA
├── icon.svg                # Ikon aplikasi
├── interpreter.test.mjs    # 21 ujian enjin
├── crop.test.mjs           # 4 ujian crop
├── .env.example            # Templat tetapan sync (tiada kunci sebenar)
├── .gitignore
└── package.json
```

## Reka bentuk

- Tema gelap ungu: latar `#0a0812`, panel `#1a1628`, gradien jenama lavender → ungu → pudina (`#a78bfa → #8b5cf6 → #6ee7b7`).
- Fon Inter untuk teks, dan Pacifico untuk tajuk serta kiraan hari pada kad Tarikh Penting.
- Lencana keutamaan: Kritikal merah, Tinggi kuning, Sederhana lavender, Rendah pudina.
- Setiap butang, medan, suis dan tab sekurang-kurangnya 44px untuk sentuhan, dengan cincin fokus yang jelas untuk papan kekunci.
- Suis berbentuk pil beranimasi: gelap dengan bulatan apabila mati, ungu dengan tanda ✓ apabila hidup.
- Bar tab bawah yang nipis pada skrin 820px ke bawah, dan bar sisi pada skrin lebar.
- Animasi dikurangkan apabila peranti meminta *reduced motion*.

## Privasi

Tiada penjejakan. Tanpa log masuk, semua data kekal dalam `localStorage` peranti anda dan tiada apa dihantar ke mana-mana. Jika anda log masuk ke sync Supabase, salinan data disimpan dalam akaun Supabase anda.

## Lesen

MIT
