# Nemu - Smart Task Manager

Tampal satu arahan kerja, dapat tugasan yang jelas. Nemu memecahkan mesej panjang jadi tugasan sebenar, dan tidak pernah mencipta tarikh, masa atau pautan yang tidak anda sebut.

Aplikasi web progresif (PWA) tanpa pelayan dan tanpa langkah binaan. Data kekal dalam peranti anda sahaja.

## ✨ Ciri-ciri Utama

### 🎯 Pemahaman Teks Pintar
Tampal mesej seperti ini:
```
Dear MPs,
Moving forward, please submit the daily sales update at 2:00 PM, 6:00 PM and 10:00 PM (EOD).
Please refer to the Daily Sales Record.
```

Nemu hasilkan tiga tugasan berasingan dengan tajuk `Submit the sales update · 2:00 PM` dan seterusnya, mengesan ulangan harian, dan menyimpan ayat rujukan sebagai ringkasan. Ucapan seperti "Dear MPs" tidak pernah jadi tajuk tugasan.

### 📅 Countdown Tarikh Penting
Jejak hari istimewa dengan **kiraan hari automatik**:
- 🎂 Hari Jadi (contoh: "86 hari sebelum hari jadi isteri")
- 💝 Ulang Tahun
- 📅 Tarikh Akhir Projek
- 🎉 Cuti & Acara
- ⭐ Lain-lain

Setiap countdown boleh diulang setiap tahun dan mempunyai warna kategori tersendiri.

### 🌐 Dwi-Bahasa (Bilingual)
Toggle antara **Bahasa Melayu** dan **English** dengan satu klik. Semua antara muka, label dan mesej bertukar secara automatik.

### 🎨 Tema Profesional
- ☀️ Tema Cerah - Bersih dan minimalis
- 🌙 Tema Gelap - Mata-friendly untuk waktu malam
- ⚡ Auto - Ikut tetapan sistem

Design system moden dengan:
- Gradient brand yang cantik (ungu-biru)
- Typography hierarchy yang jelas
- Smooth animations & micro-interactions
- Professional color palette untuk setiap priority
- Responsive mobile-first layout

### 📊 Dashboard Produktiviti
- **Hari Ini** - Tindakan paling penting dahulu
- **Tugasan Lewat** - Amaran visual merah
- **Metrics** - Jumlah, Belum Siap, Siap, Hari Ini, Lewat
- **Carian & Penapisan** - Cepat cari tugasan

### ✅ Nemu Tidak Meneka
Ini keputusan reka bentuk yang paling penting:
- "next week" → tarikh kekal kosong dengan amaran
- Tarikh tanpa jam → Nemu berkata begitu
- `12/11` → Nemu minta pengesahan (boleh jadi dua tarikh)
- Tiada apa disimpan sebelum anda tekan Simpan

## 🚀 Jalankan Secara Tempatan

Modul ES memerlukan pelayan HTTP:

```bash
python3 -m http.server 8000
# atau
npm start
```

Buka http://localhost:8000

## 📦 Muat Naik ke GitHub Pages

```bash
cd nemu
git init
git add .
git commit -m "Nemu PWA dengan countdown dan bilingual"
git branch -M main
git remote add origin https://github.com/NAMA-ANDA/nemu.git
git push -u origin main
```

Kemudian dalam repositori: **Settings → Pages → Source: Deploy from a branch → Branch: main / (root) → Save**

Selepas ~1 minit, aplikasi tersedia di `https://NAMA-ANDA.github.io/nemu/`

## 🧪 Ujian

```bash
npm test
# atau
node --test interpreter.test.mjs
```

21 ujian merangkumi penghuraian tarikh dan masa, penolakan tarikh kabur, mesej berperingkat, pemecahan kata kerja berbilang, Bahasa Melayu, dan penjanaan `.ics`.

## 📁 Struktur Projek

```
nemu/
├── index.html              # Single-page app
├── app.js                  # UI logic & event handlers
├── interpreter.js          # Text understanding engine
├── store.js                # localStorage with migration
├── i18n.js                 # Bilingual translations (ms/en)
├── styles.css              # Professional design system
├── sw.js                   # Service worker (offline mode)
├── manifest.webmanifest    # PWA manifest
├── icon.svg                # App icon
├── interpreter.test.mjs    # 21 unit tests
├── package.json            # Scripts & metadata
└── README.md               # Dokumentasi
```

## 🎨 Design Philosophy

### Visual Hierarchy
- **Headers** - SF Pro Display, 800 weight, gradient accent
- **Body** - System UI font, 15px base
- **Metrics** - Large gradient numbers dengan uppercase labels

### Color System
- **Brand** - Gradient ungu-biru (#6366f1 → #8b5cf6)
- **Priority Badges** - Critical (merah), High (oren), Medium (biru), Low (hijau)
- **Countdown Colors** - Kategori-specific gradients
- **Status** - Semantic colors untuk success/warning/error

### Spacing Rhythm
- Consistent scale: 4px, 8px, 16px, 24px, 32px, 48px
- Card padding: 24px
- Generous whitespace untuk readability

### Animations
- 150ms transitions untuk interactions
- 300ms untuk complex state changes
- Fade-in animations untuk view switches
- Smooth toast notifications

## 🔄 Ciri-ciri Lanjutan

### Tugasan
- ✅ Checklist per-tugasan
- 🔄 Ulangan (Harian, Hari Bekerja, Mingguan, Bulanan, Tahunan)
- 🎯 Keutamaan automatik (Kritikal, Tinggi, Sederhana, Rendah)
- 👤 Pemilik tugasan
- 📥 Muat turun .ics untuk kalendar
- 🔔 Penggera boleh laras (0-1440 minit)

### Countdown
- 📆 Kiraan hari automatik
- 🎨 6 kategori dengan warna tersendiri
- 🔄 Pilihan ulang tahunan
- 📅 Format tarikh mengikut bahasa
- ⚠️ Visual "HARI INI" dan "LEWAT"

### Data
- 💾 Sandaran JSON
- 📤 Pulihan dari sandaran
- 🗑️ Padam tugasan siap
- 🔄 Migrasi automatik dari versi lama

## 🛡️ Privasi

**Tiada pelayan. Tiada akaun. Tiada tracking.**

Semua data kekal dalam `localStorage` peranti anda. Tiada data dihantar ke mana-mana. Aplikasi berfungsi sepenuhnya luar talian selepas kali pertama dibuka.

## 📜 Lesen

MIT

---

## 🌟 Versi Upgrade

Versi ini adalah **upgrade besar** dari Nemu asal dengan:

1. **Bilingual system** - Toggle Melayu ↔ English
2. **Countdown feature** - Jejak tarikh penting dengan kiraan hari
3. **Professional UI/UX** - Design system moden dan konsisten
4. **Better color theme** - Gradient brand productivity-focused
5. **Improved navigation** - 5 views dengan mobile bottom bar
6. **Enhanced metrics** - Dashboard dengan visual metrics
7. **Smooth animations** - Micro-interactions yang polished
8. **Better typography** - Display font untuk headers
9. **Responsive design** - Mobile-first dengan breakpoints
10. **Accessibility** - Focus states, ARIA labels, semantic HTML

### Apa Yang Dikekalkan
- ✅ Enjin pemahaman teks (21 ujian lulus)
- ✅ Prinsip "Nemu tidak meneka"
- ✅ Offline-first PWA
- ✅ Migrasi data dari versi lama
- ✅ Zero dependencies

### Yang Ditambah
- ✨ Countdown tarikh penting
- 🌐 Sistem dwi-bahasa
- 🎨 Professional design system
- 📊 Metrics dashboard
- 🎯 Better visual hierarchy
- 💫 Smooth transitions

---

**Dibina dengan ❤️ untuk produktiviti yang lebih baik**
