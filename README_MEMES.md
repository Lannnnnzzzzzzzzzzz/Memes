# Memes - ur harness favorite

Memes adalah harness chat AI serverless. Identitas visualnya **Ink +
Lime**: latar gelap Ink `#0D0D12`, aksen Lime `#C8F04B` dan violet
`#8B7CFF`, logo Memes baru, layar awal kosong (tanpa mask splash),
dan sidebar yang bisa dibuka-tutup (awal tampil sebagai rail ikon).

## Fitur

1. **Import /models otomatis** — daftar model diambil dari endpoint
   OpenAI-compatible yang dikonfigurasi, cache 5 menit, gagal = fallback
   daftar bawaan. Tidak perlu edit `CUSTOM_MODELS` manual.
2. **Search web serverless** — toggle 🔍 Search di toolbar chat. Hasil
   Exa/Tavily disuntikkan sebagai konteks + sumber. Tanpa key, fitur
   nonaktif rapi (toast pemberitahuan).
3. **Baca URL** — link di pesan diambil isinya server-side (maks 3 URL,
   200 KB, 8000 karakter), guard SSRF: hanya http/https publik, IP
   privat/localhost dan redirect ke privat diblokir.
4. **Preset "Memes Bebas"** — mask bawaan bahasa Indonesia, system prompt
   bebas, model mengikuti `DEFAULT_MODEL`/model global.
5. **Tes koneksi endpoint** — tombol di Pengaturan → OpenAI.
6. **Multi-endpoint** — simpan beberapa endpoint (nama, baseUrl, apiKey),
   ganti dari dropdown. Tersimpan lokal di browser saja.
7. **Riwayat sinkron WebDAV** — bawaan: Pengaturan → Sinkronisasi
   → WebDAV, isi endpoint/username/password WebDAV kamu (mis. Nextcloud,
   InfiniCloud, atau server WebDAV sendiri), lalu Sinkronkan. Tidak ada
   backend baru.
8. **Branding Memes + default bahasa Indonesia.**
9. **Fallback otomatis antar endpoint** — endpoint utama gagal, request
   dicoba ke endpoint lain yang tersimpan.
10. **Download file dari blok kode** — blok kode bisa diunduh sebagai file.
11. **Upload foto vision** — foto dikirim untuk dianalisis model vision,
    tanpa disimpan di server.
12. **Tempel foto dari clipboard** — paste gambar langsung ke kolom chat.
13. **Penghitung token** — perkiraan token percakapan ditampilkan.
14. **Memori percakapan lokal** — konteks penting tersimpan lokal di
    browser.
15. **Tombol lanjutkan** — melanjutkan jawaban yang terpotong.
16. **Baca dokumen di browser** — PDF, Word, dan teks diekstrak di browser
    sebelum dikirim sebagai konteks.
17. **Canvas kode panel samping** — kode dibuka dan diedit di panel samping.
18. **Sumber web klik-able** — hasil search menampilkan sumber yang bisa
    diklik.
19. **Saran pertanyaan lanjutan** — usulan pertanyaan berikutnya setelah
    jawaban.

MCP sengaja TIDAK dinyalakan.

## Deploy ke Vercel

1. Push repo ini ke GitHub kamu, import di Vercel (framework Next.js,
   terdeteksi otomatis).
2. Isi Environment Variables. Env yang **wajib hanya `CODE`**; API key dan
   endpoint diatur di **Settings browser** (multi-endpoint, tersimpan lokal
   di browser), jadi `BASE_URL`/`OPENAI_API_KEY` tidak wajib di server.

   | Env | Wajib | Keterangan |
   |---|---|---|
   | `CODE` | ya | Password halaman, biar orang lain tidak ikut memakai |
   | `SEARCH_API_KEY` | hanya bila search dipakai | Key Exa atau Tavily untuk fitur search |
   | `SEARCH_PROVIDER` | tidak | `exa` (default) atau `tavily` |
   | `BASE_URL` | tidak | Endpoint OpenAI-compatible **tanpa** `/v1`, mis. `https://9vercel-three.vercel.app`. Boleh dikosongkan bila endpoint diatur di Settings browser |
   | `OPENAI_API_KEY` | tidak | API key endpoint tersebut; boleh dikosongkan bila diisi di Settings browser |
   | `DEFAULT_MODEL` | tidak | Model default, mis. `Anuan` |
   | `CUSTOM_MODELS` | tidak | Opsional sekarang, model diimpor otomatis. Format lama tetap jalan, mis. `-all,+Anuan@OpenAI` |

3. Deploy. Buka URL-nya, masukkan `CODE`, atur endpoint + API key di
   Settings bila belum diisi lewat env, lalu chat.

Catatan: `BASE_URL` tanpa `/v1` karena Memes menambahkan
`/v1/chat/completions` dan `/v1/models` sendiri.

## Lokal

```bash
yarn install
yarn dev
```
