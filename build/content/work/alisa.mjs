export const meta = { order: 9, year: '2026', url: null, shot: null, stack: ['macOS', 'Swift', 'SwiftUI', 'RAW', 'Windows', 'WinUI 3'], related: ['services/apps-and-tools', 'work/smart-clipboard'] };

export const he = {
  title: 'Alisa',
  description: 'Alisa היא אפליקציית צילום ל־Mac: מיון מהיר של תמונות מהמקלדת, ועריכת RAW בסגנון Lightroom. גרסת ווינדוס בבנייה.',
  kicker: 'אפליקציית צילום',
  lead: 'אפליקציה ל־Mac לצלמים: עוברים על מאות תמונות מהמקלדת, בוחרים את הטובות ומפתחים אותן ישר מקובץ ה־RAW.',
  body: [
    { facts: [['סוג', 'פרויקט אישי, אפליקציית macOS'], ['שנה', '2026'], ['מה עשיתי', 'עיצוב, פיתוח, גרסת ווינדוס בדרך']] },
    { h: 'מה היא עושה' },
    { ul: [
      '**מיון:** דירוג, דחייה והעברה מהמקלדת, זום שנשאר באותה נקודה כשעוברים בין תמונות בסדרה, וזיהוי תמונות דומות שמחליט על RAW ו־JPEG יחד.',
      '**עריכה:** חשיפה, איזון לבן, עקומות, צבע לפי גוון, דירוג צבע, חידוד, הפחתת רעש, תיקון עדשה וחיתוך. כל עריכה נשמרת ועוקבת אחרי הקובץ כשהוא זז.',
      '**ייצוא:** JPEG, ‏HEIC או TIFF של 16 ביט, עם אפשרות להסיר את המיקום מהמטא דאטה.',
    ] },
    { h: 'החלטות שכדאי להסביר' },
    { p: '**מה שרואים זה מה שיוצא.** התמונה מפותחת מה־RAW עצמו, כך שהייצוא נראה כמו המסך בזמן העריכה. מדדתי את זה על קובץ CR3 של Canon.' },
    { p: '**לא נוגעת במקור.** ייצוא לעולם לא דורס קובץ ולא נכתב ליד המקורות, אלא אם בחרת בתיקייה הזאת.' },
    { p: '**ווינדוס כאפליקציה אמיתית.** לא העתקה של גרסת ה־Mac, אלא אפליקציה נפרדת שקוראת את אותם קובצי עריכה, כך שתמונה שנערכה ב־Mac נפתחת עם העריכות שלה בווינדוס.' },
    { note: 'פרויקט פרטי, בלי קישור ציבורי.' },
  ],
};

export const en = {
  title: 'Alisa',
  description: 'Alisa is a photo app for the Mac: fast keyboard culling and Lightroom-style RAW editing. A Windows version is in progress.',
  kicker: 'Photo app',
  lead: 'A Mac app for photographers: go through hundreds of shots from the keyboard, keep the good ones, and develop them straight from the RAW file.',
  body: [
    { facts: [['Type', 'Personal project, macOS app'], ['Year', '2026'], ['What I did', 'Design, build, Windows version underway']] },
    { h: 'What it does' },
    { ul: [
      '**Culling:** rate, reject and move from the keyboard, zoom that holds its spot as you step through a burst, and similar-photo grouping that decides on RAW and JPEG together.',
      '**Editing:** exposure, white balance, tone curve, colour mixer, colour grading, sharpening, noise reduction, lens correction and crop. Every edit is saved and follows the file when it moves.',
      '**Export:** JPEG, HEIC or 16-bit TIFF, with the option to strip location from the metadata.',
    ] },
    { h: 'Decisions worth explaining' },
    { p: '**What you see is what you export.** Photos are developed from the RAW itself, so the export matches the screen while editing. I measured it on a Canon CR3.' },
    { p: '**Originals are safe.** Export never overwrites a file and never writes next to the originals unless you pick that folder.' },
    { p: '**Windows as a real app.** Not a port of the Mac one, but its own app that reads the same edit files, so a photo edited on the Mac opens with its edits on Windows.' },
    { note: 'Private project, no public link.' },
  ],
};
