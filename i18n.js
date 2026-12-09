'use strict';
/* Sistem dwi-bahasa untuk Nemu */

export const TRANSLATIONS = {
  ms: {
    // Navigation
    nav_capture: 'Faham',
    nav_today: 'Hari Ini',
    nav_tasks: 'Tugasan',
    nav_countdown: 'Tarikh Penting',
    nav_settings: 'Tetapan',

    // Capture view
    capture_title: 'Satu arahan.',
    capture_subtitle: 'Satu tugasan yang jelas.',
    capture_desc: 'Tampal mesej kerja, nota atau fikiran. Nemu pecahkan jadi tugasan sebenar dan tidak sekali-kali mencipta tarikh yang anda tidak sebut.',
    capture_label: 'Arahan, mesej atau nota',
    capture_placeholder: 'Contoh: Submit the daily sales update at 2 PM, 6 PM and 10 PM. Refer to the Daily Sales Record.',
    capture_understand: 'Faham teks ini',
    capture_clear: 'Kosongkan',

    // Sample buttons
    sample_sales: 'Cuba contoh',

    // Today view
    today_title: 'Hari Ini',
    today_subtitle: 'Tindakan paling penting dahulu.',
    today_empty: 'Tiada tugasan untuk hari ini. Rehat sekejap! ☕',
    today_next_action: 'Tindakan seterusnya',
    today_upcoming: 'Akan datang',

    // Tasks view
    tasks_title: 'Tugasan',
    tasks_search: 'Cari',
    tasks_search_placeholder: 'Cari tugasan',
    tasks_filter: 'Tapis',
    tasks_filter_open: 'Belum siap',
    tasks_filter_done: 'Siap',
    tasks_filter_all: 'Semua',
    tasks_empty_open: 'Tiada tugasan. Mulakan dengan Faham! 🎉',
    tasks_empty_done: 'Tiada tugasan siap.',
    tasks_empty_search: 'Tiada tugasan sepadan.',

    // Countdown view
    countdown_title: 'Tarikh Penting',
    countdown_subtitle: 'Jejak hari istimewa dan tarikh akhir penting.',
    countdown_add: 'Tambah Tarikh Penting',
    countdown_empty: 'Tiada tarikh penting. Tambah hari jadi, ulang tahun atau tarikh akhir projek!',
    countdown_days_before: 'hari lagi',
    countdown_today: 'HARI INI',
    countdown_overdue: 'hari lepas',
    countdown_edit: 'Ubah',
    countdown_delete: 'Padam',
    countdown_title_label: 'Tajuk',
    countdown_title_placeholder: 'Contoh: Hari Jadi Isteri',
    countdown_date_label: 'Tarikh',
    countdown_color_label: 'Warna',
    countdown_category_label: 'Kategori',
    countdown_category_birthday: '🎂 Hari Jadi',
    countdown_category_anniversary: '💝 Ulang Tahun',
    countdown_category_deadline: '📅 Tarikh Akhir',
    countdown_category_holiday: '🎉 Cuti',
    countdown_category_event: '📌 Acara',
    countdown_category_other: '⭐ Lain-lain',
    countdown_repeat_label: 'Ulang setiap tahun',
    countdown_save: 'Simpan',
    countdown_cancel: 'Batal',

    // Settings view
    settings_title: 'Tetapan',
    settings_language: 'Bahasa',
    settings_language_ms: '🇲🇾 Bahasa Melayu',
    settings_language_en: '🇬🇧 English',
    settings_theme: 'Tema',
    settings_theme_light: '☀️ Cerah',
    settings_theme_dark: '🌙 Gelap',
    settings_theme_auto: '⚡ Auto',
    settings_name: 'Nama anda',
    settings_name_placeholder: 'Nama (pilihan)',
    settings_reminder: 'Masa peringatan',
    settings_alarm: 'Penggera',
    settings_alarm_0: 'Pada waktunya',
    settings_alarm_5: '5 minit sebelum',
    settings_alarm_15: '15 minit sebelum',
    settings_alarm_30: '30 minit sebelum',
    settings_alarm_60: '1 jam sebelum',
    settings_alarm_1440: '1 hari sebelum',
    settings_data: 'Data',
    settings_backup: 'Muat turun sandaran',
    settings_restore: 'Pulihkan dari sandaran',
    settings_clear_done: 'Padam tugasan siap',
    settings_version: 'Versi',
    settings_privacy: 'Data anda kekal dalam peranti ini.',
    settings_autobackup: 'Sandaran automatik',
    settings_autobackup_on: 'Aktif',
    settings_autobackup_off: 'Tidak aktif',
    settings_autobackup_sub: 'Disemak setiap 3 saat · {n} salinan dalam peranti',
    settings_autobackup_download: 'Muat turun',
    settings_autobackup_full: 'Ruang peranti hampir penuh. Salinan automatik dijeda; guna Muat turun.',

    // Preview
    preview_found: 'Nemu jumpa',
    preview_tasks: 'tugasan',
    preview_check: 'Semak dahulu. Tiada apa disimpan sebelum anda tekan Simpan.',
    preview_objective: 'Tujuan:',
    preview_no_guess: 'Nemu tidak meneka:',
    preview_ready: 'Sedia',
    preview_needs_review: 'Perlu semakan',
    preview_save: 'Simpan tugasan',
    preview_cancel: 'Batal',
    preview_include: 'Sertakan',
    preview_bulk_due: 'Tarikh dan masa',
    preview_bulk_repeat: 'Ulangan',
    preview_bulk_alarm: 'Penggera',
    preview_bulk_note: 'Tarikh dan masa di atas hanya dipakai pada tugasan yang belum ada tarikh sendiri.',
    preview_no_action: 'Tiada tindakan dijumpai.',
    preview_source: 'Teks asal',

    // Task card
    task_no_date: 'Tiada tarikh',
    task_edit: 'Ubah',
    task_delete: 'Padam',
    task_download_ics: 'Muat turun .ics',
    task_mark_done: 'Tandakan siap',
    task_mark_open: 'Buka semula',
    task_advance: 'Alih ke kejadian seterusnya',
    task_owner: 'Pemilik',
    task_created: 'Dicipta',
    task_updated: 'Dikemas kini',

    // Priority
    priority_critical: 'Kritikal',
    priority_high: 'Tinggi',
    priority_medium: 'Sederhana',
    priority_low: 'Rendah',

    // Repeat
    repeat_none: 'Tidak berulang',
    repeat_daily: 'Harian',
    repeat_weekdays: 'Hari bekerja',
    repeat_weekly: 'Mingguan',
    repeat_monthly: 'Bulanan',
    repeat_yearly: 'Tahunan',

    // Status
    status_offline_ready: 'Luar talian sedia',
    status_online: 'Dalam talian',

    // Toasts
    toast_saved: 'Disimpan',
    toast_deleted: 'Dipadam',
    toast_updated: 'Dikemas kini',
    toast_copied: 'Disalin',
    toast_error: 'Ralat',
    toast_backup_downloaded: 'Sandaran dimuat turun',
    toast_restored: 'Data dipulihkan',
    toast_cleared: 'Tugasan siap dipadam',

    // Metrics
    metric_total: 'Jumlah',
    metric_open: 'Belum siap',
    metric_done: 'Siap',
    metric_today: 'Hari ini',
    metric_overdue: 'Lewat',
    metric_this_week: 'Minggu ini',
  },

  en: {
    // Navigation
    nav_capture: 'Capture',
    nav_today: 'Today',
    nav_tasks: 'Tasks',
    nav_countdown: 'Countdowns',
    nav_settings: 'Settings',

    // Capture view
    capture_title: 'One instruction.',
    capture_subtitle: 'One clear task.',
    capture_desc: 'Paste work messages, notes or thoughts. Nemu breaks them into real tasks and never invents dates you didn\'t mention.',
    capture_label: 'Instructions, messages or notes',
    capture_placeholder: 'Example: Submit the daily sales update at 2 PM, 6 PM and 10 PM. Refer to the Daily Sales Record.',
    capture_understand: 'Understand this text',
    capture_clear: 'Clear',

    // Sample buttons
    sample_sales: 'Try an example',

    // Today view
    today_title: 'Today',
    today_subtitle: 'Most important actions first.',
    today_empty: 'No tasks for today. Take a break! ☕',
    today_next_action: 'Next action',
    today_upcoming: 'Upcoming',

    // Tasks view
    tasks_title: 'Tasks',
    tasks_search: 'Search',
    tasks_search_placeholder: 'Search tasks',
    tasks_filter: 'Filter',
    tasks_filter_open: 'Open',
    tasks_filter_done: 'Done',
    tasks_filter_all: 'All',
    tasks_empty_open: 'No tasks. Start with Capture! 🎉',
    tasks_empty_done: 'No completed tasks.',
    tasks_empty_search: 'No matching tasks.',

    // Countdown view
    countdown_title: 'Important Dates',
    countdown_subtitle: 'Track special days and important deadlines.',
    countdown_add: 'Add Important Date',
    countdown_empty: 'No important dates. Add birthdays, anniversaries or project deadlines!',
    countdown_days_before: 'days to go',
    countdown_today: 'TODAY',
    countdown_overdue: 'days ago',
    countdown_edit: 'Edit',
    countdown_delete: 'Delete',
    countdown_title_label: 'Title',
    countdown_title_placeholder: 'Example: Wife\'s Birthday',
    countdown_date_label: 'Date',
    countdown_color_label: 'Color',
    countdown_category_label: 'Category',
    countdown_category_birthday: '🎂 Birthday',
    countdown_category_anniversary: '💝 Anniversary',
    countdown_category_deadline: '📅 Deadline',
    countdown_category_holiday: '🎉 Holiday',
    countdown_category_event: '📌 Event',
    countdown_category_other: '⭐ Other',
    countdown_repeat_label: 'Repeat yearly',
    countdown_save: 'Save',
    countdown_cancel: 'Cancel',

    // Settings view
    settings_title: 'Settings',
    settings_language: 'Language',
    settings_language_ms: '🇲🇾 Bahasa Melayu',
    settings_language_en: '🇬🇧 English',
    settings_theme: 'Theme',
    settings_theme_light: '☀️ Light',
    settings_theme_dark: '🌙 Dark',
    settings_theme_auto: '⚡ Auto',
    settings_name: 'Your name',
    settings_name_placeholder: 'Name (optional)',
    settings_reminder: 'Reminder time',
    settings_alarm: 'Alarm',
    settings_alarm_0: 'On time',
    settings_alarm_5: '5 minutes before',
    settings_alarm_15: '15 minutes before',
    settings_alarm_30: '30 minutes before',
    settings_alarm_60: '1 hour before',
    settings_alarm_1440: '1 day before',
    settings_data: 'Data',
    settings_backup: 'Download backup',
    settings_restore: 'Restore from backup',
    settings_clear_done: 'Clear completed tasks',
    settings_version: 'Version',
    settings_privacy: 'Your data stays on this device.',
    settings_autobackup: 'Auto-backup',
    settings_autobackup_on: 'On',
    settings_autobackup_off: 'Off',
    settings_autobackup_sub: 'Checked every 3 seconds · {n} copies on this device',
    settings_autobackup_download: 'Download',
    settings_autobackup_full: 'Device storage is nearly full. Auto copies are paused; use Download.',

    // Preview
    preview_found: 'Nemu found',
    preview_tasks: 'tasks',
    preview_check: 'Review first. Nothing is saved until you press Save.',
    preview_objective: 'Objective:',
    preview_no_guess: 'Nemu never guesses:',
    preview_ready: 'Ready',
    preview_needs_review: 'Needs review',
    preview_save: 'Save tasks',
    preview_cancel: 'Cancel',
    preview_include: 'Include',
    preview_bulk_due: 'Date and time',
    preview_bulk_repeat: 'Repeat',
    preview_bulk_alarm: 'Alarm',
    preview_bulk_note: 'Date and time above only apply to tasks without their own date.',
    preview_no_action: 'No actions found.',
    preview_source: 'Original text',

    // Task card
    task_no_date: 'No date',
    task_edit: 'Edit',
    task_delete: 'Delete',
    task_download_ics: 'Download .ics',
    task_mark_done: 'Mark done',
    task_mark_open: 'Reopen',
    task_advance: 'Move to next occurrence',
    task_owner: 'Owner',
    task_created: 'Created',
    task_updated: 'Updated',

    // Priority
    priority_critical: 'Critical',
    priority_high: 'High',
    priority_medium: 'Medium',
    priority_low: 'Low',

    // Repeat
    repeat_none: 'Does not repeat',
    repeat_daily: 'Daily',
    repeat_weekdays: 'Weekdays',
    repeat_weekly: 'Weekly',
    repeat_monthly: 'Monthly',
    repeat_yearly: 'Yearly',

    // Status
    status_offline_ready: 'Offline ready',
    status_online: 'Online',

    // Toasts
    toast_saved: 'Saved',
    toast_deleted: 'Deleted',
    toast_updated: 'Updated',
    toast_copied: 'Copied',
    toast_error: 'Error',
    toast_backup_downloaded: 'Backup downloaded',
    toast_restored: 'Data restored',
    toast_cleared: 'Completed tasks cleared',

    // Metrics
    metric_total: 'Total',
    metric_open: 'Open',
    metric_done: 'Done',
    metric_today: 'Today',
    metric_overdue: 'Overdue',
    metric_this_week: 'This week',
  }
};

let currentLang = 'ms';

export function setLanguage(lang) {
  if (lang !== 'ms' && lang !== 'en') lang = 'ms';
  currentLang = lang;
  document.documentElement.setAttribute('lang', lang);
  return lang;
}

export function t(key) {
  return TRANSLATIONS[currentLang]?.[key] || key;
}

export function getCurrentLanguage() {
  return currentLang;
}
