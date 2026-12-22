# دوري التوقعات

موقع يتوقع فيه الشباب نتائج المباريات: 3 نقاط للنتيجة بالضبط، ونقطة للفائز أو التعادل الصحيح، و0 للغلط.

- الواجهة ملفات ثابتة تنشر من GitHub Pages: `index.html` و`style.css` و`app.js` و`teams.js` (أسماء الأندية بالعربي).
- البيانات في Supabase: `supabase/schema.sql` ثم نشر `supabase/functions/sync` ثم `supabase/scheduler.sql`.
- المباريات والنتائج من صفحة ESPN العامة، وتتحدث كل دقيقة وقت المباريات.
