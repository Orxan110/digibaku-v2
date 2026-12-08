// DigiBaku çatının ümumi bilik bazası: AI (_ai.js) və ehtiyat bot (_bot.js) buradan oxuyur.
// DƏYİŞMƏK ÜÇÜN YALNIZ BU FAYLI REDAKTƏ EDİN: hər blok bir sual-cavabdır.
// Qayda: yalnız DOĞRU olan məlumatı yazın. Dəqiq bilmədiyiniz şərti (zəmanət, müddət və s.) yazmayın:
// yazılmayan şeyi çat "operator dəqiq deyəcək" deyib WhatsApp-a yönləndirir.
// Yeni sual əlavə etmək üçün aşağıdakı siyahının sonuna { q: "...", a: "..." } sətri əlavə edin.

const KNOWLEDGE = [
  {
    q: "Məhsulu necə alım? Sifarişi necə verim?",
    a: "Saytda məhsulu seçin, müddəti təyin edin, ad və WhatsApp nömrənizi yazıb sifariş edin. Operator sifarişi təsdiqləyir və sizinlə WhatsApp-da əlaqə saxlayır."
  },
  {
    q: "Sifarişdən sonra məhsulu necə alacağam? Məhsul mənə necə çatdırılır?",
    a: "Sifarişiniz təsdiqləndikdən sonra operator WhatsApp-da sizə yazır, ödəniş və məhsulun sizə verilmə qaydasını orada izah edir."
  },
  {
    q: "Məhsulun istifadə qaydası necədir? Mən bunu necə işlədəcəyəm?",
    a: "Hər məhsulun istifadə qaydası fərqlidir. Əsas məlumat məhsul səhifəsindəki təsvirdə və xüsusiyyətlərdə yazılıb. Sifarişdən sonra operator sizə lazım olan addımları WhatsApp-da izah edir. Çatda məhsulun adını yazsanız, bildiyim məlumatı qısaca deyərəm."
  },
  {
    q: "Ödəniş necə olur?",
    a: "Ödəniş üsulunu və detalları operator sifariş zamanı WhatsApp-da bildirir. Çatda kart nömrəsi, parol və ya digər həssas məlumat yazmayın."
  },
  {
    q: "Nə qədər gözləməliyəm? Nə vaxt hazır olur?",
    a: "Sifarişiniz təsdiqləndikdən sonra hazırlanır. Dəqiq müddəti operator sifariş zamanı bildirir."
  },
  {
    q: "Hansı müddəti seçim?",
    a: "Qiymət siyahısına baxın və müddətlərin aylıq qiymətini müqayisə edin. Əmin deyilsinizsə, qısa müddətlə başlayıb sonra uzada bilərsiniz."
  },
  {
    q: "Sifarişimin vəziyyətinə harada baxım?",
    a: "Sifarişlərə baxmaq üçün saytda hesaba daxil olun, sonra Sifarişlər bölməsinə (orders.html) keçin. Konkret sifariş barədə operator da kömək edə bilər."
  },
  {
    q: "Operatorla necə əlaqə saxlayım?",
    a: "Çatda “Operator” yazın və ya WhatsApp düyməsinə basın. Operator mümkün olan ən qısa zamanda cavab verir."
  },
  {
    q: "Problem çıxsa nə edim?",
    a: "Operatora yazın və ya WhatsApp-dan əlaqə saxlayın, vəziyyəti izah edin. Operator baxıb kömək edəcək."
  },
  {
    q: "Axtardığım məhsul saytda yoxdur.",
    a: "Operatora yazın ki, baxsın. Bu arada oxşar məhsulları göstərə bilərəm."
  }
];

// AI promtu üçün mətn
function knowledgeBlock() {
  return [
    "DAXİLİ ÜMUMİ SUALLAR (sayt FAQ-ında olmayan suallarda bunlardan öz sözlərinlə istifadə et; burada və sayt məlumatında olmayan şərti, zəmanəti, müddəti və qaydanı UYDURMA, bilmədikdə operatora yönləndir):",
    KNOWLEDGE.map(function (k) { return "- S: " + k.q + " C: " + k.a; }).join("\n"),
    "",
    "YENİ MÜŞTƏRİ SUALLARI: müştəri “necə alım”, “necə istifadə edim”, “sifarişdən sonra nə olur” soruşanda addım-addım, sadə dildə (3–4 qısa cümlə) izah et. Konkret məhsulu bildiribsə, onun təsvir və xüsusiyyətlərindən bildiyini de, bilmədiyin hissəni operatora yönləndir. Sonda “Hansı məhsula baxırsan?” kimi sual ver ki, söhbət davam etsin."
  ].join("\n");
}

module.exports = { KNOWLEDGE, knowledgeBlock };
