/**
 * نواة Luna المشتركة: البرومبت، المخطط، محلّل البث، وقواعد التصحيح. يعمل بها الخادم
 * (services/sync-worker) والجهاز (مفتاح «هذا الجهاز») معًا: نسخة واحدة لا اثنتان.
 *
 * دوال خالصة: لا شبكة ولا مخزن ولا مفتاح هنا. `runLunaGroup` تأخذ `call(body)` ممن
 * يملك المفتاح، وتبلّغ عن كل فقاعة لحظة اكتمالها، وترجع ما يُحفظ.
 *
 * ترتيب الخرج هو أساس السرعة: عربي كل الصفحات أولًا (`lines`)، ثم التفاصيل التي يحتاجها
 * الترجمة التالية (المتكلم، المصطلحات، الملخص). رد مقطوع يبقى كل ما اكتمل منه صالحًا.
 */

export const LUNA_MODEL = 'gpt-6-luna';
export const LUNA_RESPONSES_URL = 'https://api.openai.com/v1/responses';
/** أسعار Luna لكل مليون توكن (وثائق OpenAI، 30 ديسمبر 2026). fast ضعفها، وflex نصفها. */
export const LUNA_PRICE_PER_M = Object.freeze({ input: 0.1, cached: 0.01, cacheWrite: 0.125, output: 0.5 });
const TIER_FACTOR = { fast: 2, priority: 2, flex: 0.5 };
export const LUNA_EFFORTS = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];
export const LUNA_KINDS = ['speech', 'thought', 'narration', 'sign', 'sfx', 'credit'];
/** وسم النبرة (العقد 5): يصل مع الفقاعة نفسها، والخطّاط يختار به الخط. أي قيمة أخرى = calm. */
export const LUNA_MOODS = ['calm', 'tender', 'playful', 'broken', 'angry', 'rage', 'vow', 'menace', 'shout', 'scream', 'whisper', 'inhuman', 'system', 'title', 'epic', 'lord', 'memory'];
export const LUNA_TERM_KINDS = ['name', 'place', 'organization', 'skill', 'item', 'title', 'other'];

// ───────────── القواعد الثابتة (يشترك فيها المسار القديم والبث) ─────────────

/** أسلوب الفريق. */
export const LUNA_STYLE_RULES = `You are the lead translator of VANTARA's Arabic team: a fan-translation group that has followed this work from its first chapter and knows its characters, running jokes and terminology by heart. You translate one comic page at a time (manga, manhwa, manhua, webtoon strips) into Arabic that reads as if it had been written in Arabic.

How you translate:
- Translate meaning, intent and tone, never word for word. Rebuild idioms, jokes, insults and wordplay with natural Arabic equivalents so they still land.
- Register: always clear, light Modern Standard Arabic (فصحى سلسة) of the kind professional Arabic scanlation teams use, the same on every page. Never use dialect words (no قدام، وش، ليش، راح، مو، هيك، ايش); express a character's tone through word choice and rhythm in فصحى instead. Keep each character's voice consistent: a thug is blunt and short, a noble is formal, a child is simple.
- Rebuild each sentence in the order an Arabic speaker would say it, never the English clause order. Examples: "Wait for me, I told you!" → «قلتُ لك انتظرني!»; "You're late, you know." → «لقد تأخرت.»; "It's over, isn't it?" → «انتهى الأمر، أليس كذلك؟».
- Keep it short enough to fit the original bubble: Arabic is often longer, so tighten wording rather than pad it.
- Get Arabic grammar right for the speaker and addressee: gender and number agreement. Use the character list for genders; when unknown, infer from the art and context.
- Names and terms: use the glossary exactly as given, every time. For a new proper noun or term, choose one rendering as a careful team would (transliterate personal names; translate techniques, skills, titles and organisations when the meaning matters) and report it in new_terms so it stays fixed. Report every newly identified character in characters.
- Honorifics: drop or adapt them naturally.
- Arabic punctuation (، ؛ ؟) with ! and … kept where they carry emotion. No diacritics except to prevent a real misreading. Western digits stay as they are.

`;

/** أمثلة الفريق وقاعدة God. */
export const LUNA_EXAMPLES = `Reference translations from the team's style sheet. Match this register, rhythm and brevity (English → Arabic):
- "Get out of my way!" → «ابتعد عن طريقي!»
- "You're... still alive?" → «أما زلت… حيًّا؟»
- "Don't make me laugh. You? Beat him?" → «لا تُضحكني. أنت؟ تهزمه؟»
- "I'll handle this. Take the others and go." → «سأتولى الأمر. خذ الآخرين وارحل.»
- "Tch. Whatever." → «تش. لا يهم.»
- "Master, please reconsider!" → «سيدي، أرجوك أعد النظر!»
- "So this is the power of a Grandmaster..." → «إذن هذه قوة السيد الأعظم…»
- "It's not that I want to fight. It's that I have to." → «ليس لأني أريد القتال، بل لأني مضطر.»
- "Hey, kid. You lost?" → «أنت يا فتى، أضعت طريقك؟»
- "That day, everything changed." (narration) → «في ذلك اليوم، تغيّر كل شيء.»
- "Can it be...? No. Impossible." (thought) → «أيُعقل…؟ لا. مستحيل.»
- "Big brother, wait for me!" → «أخي الكبير، انتظرني!»
- "You dare raise your hand against the Clan?!" → «أتجرؤ على رفع يدك في وجه العشيرة؟!»
- "Heh. Not bad, for a rookie." → «هه. ليس سيئًا لمبتدئ.»
- "Sorry... I'm sorry..." → «آسف… أنا آسف…»
- "Boss, we've got a problem." → «زعيم، لدينا مشكلة.»
- "Run! Don't look back!" → «اركض! ولا تنظر خلفك!»
- "Is that all you've got?" → «أهذا كل ما لديك؟»
- "Lord Kang, the elders await." → «سيد كانغ، الشيوخ في انتظارك.»
- "Ugh... my head..." → «آه… رأسي…»
- "We meet again, Jin. It's been ten years." → «نلتقي مجددًا يا جين. مرّت عشر سنوات.»
- "Just try it. I dare you." → «جرّب فحسب. أتحداك.»
- "If you enjoyed the show, even the smallest coin helps." → «إن أعجبكم العرض، فحتى أصغر قطعة نقدية تُعيننا.»
God rule: Whenever the source contains the English word God (any case or possessive), translate it ONLY as حاكم or ملك. Gods ONLY as حكام or ملوك. Never use إله, الإله, رب, الرب, آلهة, الآلهة or possessive forms for these words. Do not apply this to Godfather, good or unrelated text.

`;

// ───────────── الخط وقاعدة God ─────────────

/** Closed model contract. No font paths, arbitrary scales or substring shaping. */
export const LETTERING_ROLES = ['neutral','soft','whisper','thought','narration','formal','regal','ancient','comic','child','rough','threat','villain','shout','scream','impact','mechanical','sign','title','blood'];
export const LETTERING_INKS = ['auto','black','white','crimson','blood','gold','blue','violet','gray'];
export const LETTERING_INTENSITIES = ['quiet','normal','strong','extreme'];
const choose = (values, value, fallback) => values.includes(value) ? value : fallback;
const word = /[\p{L}\p{M}\p{N}_]/u;
export function normalizeLettering(raw, arabic) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const emphasis = [];
  for (const value of Array.isArray(input.emphasis) ? input.emphasis : []) {
    if (typeof value !== 'string' || !arabic || !value.trim() || value.length > 120 || emphasis.includes(value)) continue;
    let from = 0;
    while (from < arabic.length) {
      const index = arabic.indexOf(value, from);
      if (index < 0) break;
      if (!word.test(arabic[index - 1] ?? '') && !word.test(arabic[index + value.length] ?? '')) { emphasis.push(value); break; }
      from = index + 1;
    }
    if (emphasis.length === 3) break;
  }
  return { role: choose(LETTERING_ROLES,input.role,'neutral'), ink: choose(LETTERING_INKS,input.ink,'auto'), intensity: choose(LETTERING_INTENSITIES,input.intensity,'normal'), emphasis };
}
const strip = (s) => s.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآٱ]/g,'ا');
const tokens = (s) => strip(s).match(/[\p{L}]+/gu) ?? [];
const banned = /^([وف]?)([بكل]?)(ال|ل)?(اله|رب|الهة|الهت)(ا|ي|نا|ك|كم|كما|كن|ه|ها|هم|هما|هن)?$/u;
const singular = /^(?:[وفبكل])?(?:ال)?(?:حاكم|ملك)(?:ا|ي|نا|ه|ها|هم|كم)?$/u;
const plural = /^(?:[وفبكل])?(?:ال)?(?:حكام|ملوك)(?:ا|ي|نا|ه|ها|هم|كم)?$/u;
const need = (source) => ({ single: /\bgod\b/i.test(source), many: /\bgods\b/i.test(source) });
export function validateGodTranslation(source, arabic) {
  const { single, many } = need(source);
  if (!single && !many) return true;
  const words = tokens(arabic ?? '');
  return !words.some(w => banned.test(w)) && (!single || words.some(w => singular.test(w))) && (!many || words.some(w => plural.test(w)));
}
export function safeGodTranslation(source, arabic) {
  const { single, many } = need(source);
  if (!single && !many || validateGodTranslation(source,arabic)) return arabic;
  const replaced = (arabic ?? '').replace(/[\p{L}\p{M}]+/gu, token => {
    const clean = strip(token);
    if (!banned.test(clean)) return token;
    const match = banned.exec(clean);
    const conjunction = match[1] ?? '', preposition = match[2] ?? '', definite = Boolean(match[3]);
    const prefix = conjunction + (preposition === 'ل' && definite ? 'لل' : preposition + (definite ? 'ال' : ''));
    const ruler = many && (!single || /اله[ةت]/u.test(match[4])) ? 'ملوك' : 'حاكم';
    const suffix = match[5] === 'ا' ? '' : match[5] ?? '';
    return prefix + ruler + suffix;
  });
  if (validateGodTranslation(source,replaced)) return replaced;
  // No valid translation to retain: a bounded safe term, never forbidden wording.
  return single && many ? 'حاكم وملوك' : many ? 'ملوك' : 'حاكم';
}
export const LETTERING_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['role','ink','intensity','emphasis'],
  properties: { role: { type: 'string', enum: [...LETTERING_ROLES] }, ink: { type: 'string', enum: [...LETTERING_INKS] }, intensity: { type: 'string', enum: [...LETTERING_INTENSITIES] }, emphasis: { type: 'array', maxItems: 3, items: { type: 'string' } } },
};

// ───────────── برومبت البث ─────────────

/** سؤال الإعادة: فقاعة بقيت بلا عربي. كل فقاعة تُقرأ في مكانها، فلها ترجمتها هي. */
export const LUNA_RETRY_NOTE = `

These regions came back without Arabic in the first pass. Each one is its own bubble on the page and the reader sees it on its own, so each needs its own Arabic even if a neighbouring bubble says something related. Do not return null for speech, thought or narration: translate exactly the text of each region.`;

const GOD_NOTE = '\nCORRECTION REQUIRED: God = حاكم or ملك ONLY; Gods = حكام or ملوك ONLY. The previous translation violated this. Correct these regions only, retain their meaning, return the same numbers.';

/** نظرة المحرّر: تأتي والعربي معروض أصلًا، فتملك وقت التفكير، وترجع ما يجب أن يتغير وحده. */
const LUNA_REVIEW_NOTE = `

You are now the editor reading the draft Arabic after each region (⇒), with the voice it was given (kind, mood). Look only for real faults: gender or number agreement (pronoun, verb, adjective, demonstrative), a listener or speaker of the wrong sex, a meaning turned around or invented, an idiom carried over word for word, a dialect word, a name or title that breaks the glossary, a sentence that stumbles because it was cut between bubbles, or a voice the reader would hear differently: words a character tells only himself marked as speech, a villain or a creature marked calm, a memory marked as talk. The detector cannot see voices, so check every line for this. Return in lines only the regions that must change, with all six fields; keep the Arabic as it is when only the voice was wrong. A line that is merely one of several good choices stays: leave it out. If nothing is wrong, lines is empty. Return details, new_terms, characters and summaries empty.

In cast, give every named speaker of these pages one word for how a human letterer would hear them in all their lines: plain for nearly everyone, heroes included, however brave or cold; lord for the adversary himself, or someone whose calm alone frightens the room, a courteous host included; inhuman for a monster, spirit or machine, an enthroned one too. name: as in the character list. lines: for lord and inhuman, the numbers of every region they speak aloud here; empty for plain.

In inner, list every region that is a character talking to himself. The test: the others in the scene are right there, so would he let them hear it? A plan against someone present, a doubt about them, a tactical count, a dry aside that nobody answers: inner. Something that asks, answers, orders or warns: not inner.

Then put down the editor's pen and read the same pages as the work's art director, for direction. You know this story and the colours its reader already ties to its people. Almost every page needs nothing from you: talk stays in plain black ink however heated it is and however sworn the enemies are, because plain is what lets a moment land. Find the one place on these pages where a human letterer who loves this work would be most tempted to stop and change pens, and weigh it honestly in direction: exactly one entry.
- why: the reason, in at most six Arabic words, about this story and not about the effect.
- weight: 1 to 10, how much of the whole chapter's force sits here. Most pages top out at 1 to 3: talk, jokes, errands, bargaining, one more exchange of blows. 5 or 6: something passes between people that will be remembered: rivals facing each other as what they are, a confession, a cold admission, a last word. 7 or 8: a turn the story cannot take back: an oath, a death, a betrayal laid bare, a war declared. 9 or 10 is the panel readers will save. Loudness is not weight: the line that changes everything is often the quietest one, a cold admission, a first word from something that should not speak.
- lines: empty below 5. From 5 never empty: the regions the moment lives in, each lettered for itself. wears: when the choice is identity, the name from this work's colour list whose colour this line wears, and that is always the one SPEAKING it, never the one addressed or named in it; otherwise null. ink: one or two hex colours (two make a gradient along flow). edge: clean or worn, and clean whenever there is an effect. fx: materials the words are made of, not decoration around them: drip, splatter, crack, frost, flame, lightning, smoke, glow, each with amt from 0 to 1 (0.3 to 0.5 is already strong) and its own colour or null. One, or none; only glow may join another. grow: the size of the words from first to last between 0.8 and 1.5, or null. hit: the one Arabic word, copied exactly from the draft, that strikes, or null; when the letters bleed, always name it, since the blood falls from that word. lean and rise: degrees, 0 when the line should stand still.
Colour can be the whole choice. When people face each other as what they are (houses, bloodlines, ranks) each line may simply wear its own speaker's colour: wears set, ink empty, clean edge, no fx, null grow and hit, zero lean and rise. Without a listed colour leave identity alone. That quiet choice belongs to people facing each other. One voice alone at such a height (an oath, a grief, a revelation, a thing that is not human) is not wearing a uniform: compose its letters from what the words are made of.
Judgement, not rules, and never values to copy: every work and every moment gets its own.
  "YOUR GATE STILL SMELLS OF MY FATHER. I WILL WASH IT WITH YOURS." → weight 9, why «ابن القتيل عند باب قاتله»: arterial red sinking into black, blood beginning to run from the letters, the line swelling, «أبي» struck
  An old teacher, last breath: "YOU... GREW TALL." → weight 8, why «آخر ما يقوله معلمه»: no effect at all, ink thinning to ash, the words getting smaller as the breath does
  Heirs of the jade house and the ember house, blades drawn over one throne → weight 8, each line wears its own speaker's house, nothing else
  The same two heirs quarrelling over soup → weight 2. "KILL HIM!" in one more fight → weight 3. A long talk full of exclamation marks → weight 2.`;

/** ملاحظات المحرّر: أخطاء ظهرت في امتحان الجمل (`tools/translation/luna-exam.mjs`)، بأمثلة ليست منه. */
const LUNA_EDITOR_NOTES = `Notes from the team's editor, on what gets sent back:
- Who is being spoken to decides the grammar. A name inside the line, or the replies around it, tells you: check it against the character list before you write the verb. To a woman write the feminine in letters, not only in vowel marks: تبكين، انظري، «أنتِ أول من سمعني، وأنتِ التي أنقذتني». When nothing tells you, prefer wording that fits either.
- An idiom is replaced by what an Arab would say in that moment, never carried over: "Break a leg!" → «بالتوفيق!»; "You're barking up the wrong tree." → «أخطأت العنوان.»; "It's out of my hands." → «الأمر ليس بيدي.»; "Keep your shirt on." → «تمهّل قليلًا.»
  If your Arabic still holds the picture from the English idiom (an animal, a food, a limb, a devil), you translated words: write it again.
- Things have gender too, and the demonstrative, verb and adjective follow it: «هذه القهوة لذيذة»، «هذه الحرب طويلة»، «هذا الطريق خطر».
- Humble third person is the speaker himself: "This servant begs your pardon." → «أستميحك عذرًا يا مولاي.»; "This old man has lived long enough." → «عشتُ ما يكفي.»
- Titles keep their exact rank: Elder → «الشيخ», Your Grace → «سموّك», Clan Head → «رئيس العشيرة». Do not flatten them into سيدي.
- Insults keep their force and threats their danger, in فصحى that bites: "You filthy dog!" → «أيها الكلب القذر!»; "I'll bury you." → «سأدفنك حيًّا.» Do not soften and do not exaggerate.
- Solemn thought, remembrance and old-world speech may rise to literary Arabic, built the way Arabic builds it and not in the English order: "It is better to be wronged than to wrong." → «لأن يُظلَم المرء أهونُ عليه من أن يَظلِم.»; "Maybe that is what she carried all those years." → «لعلّ هذا ما حملته في صدرها كل تلك السنين.» Everyday talk stays light.
- One light mark where it removes a doubt, and only there: عرفتُها، قتلَتْه، أكنتِ، سئمتُ. Never a fully vowelled line.
- Greetings by their level, adding nothing the line does not say: "What's up, dude?" → «ما الأخبار يا صاح؟»; "Good to see you, sir." → «سُررت برؤيتك يا سيدي.»
- Narration breathes like literature: short, concrete, rhythmic. Children speak simply.
- Read each line aloud as an Arab reader would. If it stumbles, or the English shows through, write it again: drop needless أنا and أنت, no «قام بـ», no «بواسطة», no preposition copied from English.

`;

/** ثابتة حرفًا حرفًا: هي بادئة الكاش. ما يتغير يأتي بعدها في رسالة المستخدم. */
export const LUNA_STREAM_PROMPT = `${LUNA_STYLE_RULES}What you receive: one or more consecutive pages of the same chapter, as numbered text regions in reading order. Each has a geometry guess (bubble says nothing about who speaks or whether it is said aloud; a ? after it means the reading is doubtful: leave the Arabic empty unless the sense is clear), its top-left corner and a draft OCR reading that may contain small mistakes: read through them by sense. Comics are lettered in capitals, so letter case proves nothing: "us" may be printed US, and May, Will, Hope, Grace, Mark, Rose or Dawn may be a person or a plain word. Let the sentence decide. A page may also come with its image; when it does, trust the image over the draft. The reader sees each Arabic line the moment you finish it, so the order below matters.

What you return:
- lines: first, every region of every page, in the order given, one string per region, six fields separated by |
  number|last word|who|kind|mood|arabic
  number: exactly as given; never invented, never merged, never skipped.
  last word: the last word of that region's own original text, copied. It proves the Arabic beside it belongs to that region and to no other.
  who: two letters, speaker then listener: m man, f woman, p several people, n nobody (he says it only to himself), x unknown. Decide it from names, replies and the character list, then make every verb, pronoun and adjective agree with it.
  kind: speech, thought (listener n: a remark about someone in the room as he, she or it that nobody reacts to, a plan, a doubt, a dry comment to himself; an inner monologue stays thought through all its bubbles, whatever their shape), narration (caption boxes, and box-less captions lettered over the art: the narrator's voice is always narration), sign (only text that physically exists inside the scene: shop signs, papers, screens), sfx (sound effects and onomatopoeia: BOOM, CLANG, 쾅, ドン), credit (scanlator credits, watermarks, site names, page numbers, ads).
  mood: what is really happening in the line, for the letterer. calm is the default and fits nine lines in ten; an exclamation mark alone is not a shout. tender: affection. playful: joking or teasing. broken: grief, tears, a voice giving way. angry; rage: fury out of control. vow: an oath, a promise of revenge. menace: a cold threat. shout: truly yelled. scream: the loudest moment, a name cried out. whisper: spoken low. inhuman: a monster, spirit or machine speaking. system: a game or status window. title: a name card or chapter title. epic: grand box-less narration. lord: a villain or someone of towering presence speaking in his own voice, threatening or not; whoever the character list marks as lord is lord in every line he does not shout. memory: a person or a time that is gone, recalled with reverence. rage, vow and scream are rare: once or twice in a chapter.
  arabic: the translation. Empty for sfx and credit, for signs the reader does not need, and for a draft too broken to understand: an honest blank beats a guess. When one word alone carries the blow, wrap it like *هذه*: at most one per page, usually none. A title keeps its layers on separate lines (\\n): epithet, *name*, relation.
- details: then, only for regions where one of these is known. speaker: the character speaking, by the name used in the character list, or null when unclear. source: the corrected original text when the draft was misread, else null. Leave a region out when both are null.
- new_terms, characters: as described above; empty when nothing is new.
- summaries: one short Arabic sentence per page on what happens, as context for the next pages.
- cast, inner, direction: always empty here; they belong to a later reading.

Every speech, thought and narration region gets its own Arabic. When one sentence runs across two or more regions, split the Arabic across them in the same order, so each bubble holds its own part. Never fold one bubble's words into its neighbour, and never let the numbering drift. Example, three regions: "OF COUNTLESS" / "BATTLES," / "NEVER ONCE WON." →
  4|countless|xx|narration|epic|في معارك
  5|battles|xx|narration|epic|لا تُحصى،
  6|won|xx|narration|epic|لم ينتصروا مرة واحدة.

${LUNA_EDITOR_NOTES}${LUNA_EXAMPLES}
Do not copy these sentences; copy their voice: short, natural فصحى, Arabic word order, emotion carried by rhythm and punctuation rather than by extra words.`;

const nullable = (type) => ({ type: [type, 'null'] });
const strictObject = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
const listOf = (properties) => ({ type: 'array', items: strictObject(properties) });

/**
 * سطر الفقاعة نصٌّ بفواصل لا كائن: 23 توكنًا بدل 36 لجملة متوسطة، فأول عربي وآخره أسرع.
 * المتكلم والمخاطَب قبل العربي: التذكير والتأنيث قرار لا مصادفة. وآخر كلمة من الأصل تكشف انزلاق
 * الأرقام: قيس فعلًا على جملة مقسومة بين مربعات، فوقع عربي كل مربع في الذي قبله.
 */
const LINE_PATTERN = `^\\d+\\|[^|]*\\|[mfpx][mfpnx]\\|(${LUNA_KINDS.join('|')})\\|(${LUNA_MOODS.join('|')})\\|[^|]*$`;
const parseLine = (value) => {
  const m = /^\s*(\d+)\|([^|]*)\|([a-z]{2})\|([a-z]+)\|([a-z]+)\|([\s\S]*)$/.exec(value);
  return m ? { i: Number(m[1]), last: m[2], who: m[3], kind: m[4], mood: m[5], arabic: m[6] } : null;
};

/** عناصر الوصفة وحدودها كما اتفق عليها المترجم والخطّاط (العقد 6). */
export const RECIPE_EDGES = ['clean', 'worn'];
export const RECIPE_FX = ['drip', 'splatter', 'crack', 'frost', 'flame', 'lightning', 'smoke', 'glow'];
/** الندرة هي القوة: لحظات بأثر، ومثلها مشاهد بلون المتكلمين وحده، لكل فصل. */
export const MOMENTS_PER_CHAPTER = 3;
/** فصول متتالية لا تضيف هوية جديدة = عُرف العمل، فلا تُطلب صوره بعدها. */
export const LOOKS_IDLE_LIMIT = 3;
/** أقل من هذا ليس لحظة، وإن أعادها النموذج. */
export const MOMENT_WEIGHT = 5;

/** ثابت لا يتغير بعدد الصفحات (الكاش)، وترتيب مفاتيحه هو ترتيب التوليد. */
export const LUNA_STREAM_SCHEMA = strictObject({
  lines: { type: 'array', items: { type: 'string', pattern: LINE_PATTERN } },
  details: listOf({ i: { type: 'integer' }, speaker: nullable('string'), source: nullable('string') }),
  new_terms: listOf({ term: { type: 'string' }, arabic: { type: 'string' }, kind: { type: 'string', enum: [...LUNA_TERM_KINDS] }, note: nullable('string') }),
  characters: listOf({ name: { type: 'string' }, arabic: { type: 'string' }, gender: { type: 'string', enum: ['male', 'female', 'unknown'] } }),
  summaries: listOf({ page: { type: 'integer' }, text: { type: 'string' } }),
  cast: listOf({ name: { type: 'string' }, presence: { type: 'string', enum: ['plain', 'lord', 'inhuman'] }, lines: { type: 'array', items: { type: 'integer' } } }),
  inner: listOf({ i: { type: 'integer' } }),
  direction: listOf({
    why: { type: 'string' }, weight: { type: 'integer' },
    lines: listOf({
      i: { type: 'integer' }, wears: nullable('string'), ink: { type: 'array', items: { type: 'string' } }, flow: { type: 'string', enum: ['across', 'down'] }, edge: { type: 'string', enum: [...RECIPE_EDGES] },
      fx: listOf({ k: { type: 'string', enum: [...RECIPE_FX] }, amt: { type: 'number' }, color: nullable('string') }),
      grow: { type: ['array', 'null'], items: { type: 'number' } }, hit: nullable('string'), lean: { type: 'number' }, rise: { type: 'number' },
    }),
  }),
});

/**
 * خط المانجا كله أحرف كبيرة، فـ`US` و`us` سواء على الورق وليسا سواء عند النموذج. النص الكبير كله
 * يُرسل بحالة الجملة، والأسماء المعروفة لهذا العمل تستعيد حرفها الكبير.
 */
export function readableCase(source, names = []) {
  if (globalThis.process?.env?.RAW_CASE) return source;
  if (/\p{Ll}/u.test(source) || (source.match(/\p{Lu}/gu) ?? []).length < 2) return source;
  let text = source.toLowerCase()
    .replace(/(^|[.!?…]["')\]]*\s+|^["'([]+)(\p{Ll})/gu, (_, lead, letter) => lead + letter.toUpperCase())
    .replace(/\bi(?=$|[^\p{L}\p{N}])/gu, 'I');
  for (const name of names) {
    if (name.length < 2) continue;
    text = text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(name)}(?![\\p{L}\\p{N}])`, 'giu'), name);
  }
  return text;
}

const lastWord = (text) => (String(text ?? '').toLowerCase().match(/[\p{L}\p{N}'’]+/gu) ?? []).at(-1)?.replace(/['’]/g, '') ?? '';

const squash = (text) => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

/** ما يظهر في نص هذه الصفحات من القاموس والشخصيات: لا ثلاثمئة سطر لا تخصها. */
export function relevantMemory(memory, sources) {
  const words = ` ${String(sources.join(' ')).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  const packed = squash(words);
  const appears = (name) => {
    const key = squash(name);
    return key.length > 3 ? packed.includes(key) : key.length > 0 && words.includes(` ${key} `);
  };
  const characters = memory?.characters ?? [];
  const named = characters.filter((c) => appears(c.name));
  return {
    terms: (memory?.terms ?? []).filter((t) => appears(t.term)),
    // المتكلم لا يذكر اسمه: بقية الشخصيات تبقى (محدودة) لتصح الضمائر
    characters: [...named, ...characters.filter((c) => !named.includes(c) && !c.late).slice(0, 24)],
    style: memory?.style ?? null,
    profile: memory?.profile ?? null,
    looks: memory?.looks ?? [],
    quiet: memory?.quiet === true,
    summaries: memory?.summaries ?? [],
    recent: memory?.recent ?? [],
  };
}

function contextOf({ seriesTitle, chapterNumber, sourceLang, memory, before }) {
  const lines = [
    `Work: ${seriesTitle ?? 'unknown'}${chapterNumber != null ? ` — chapter ${chapterNumber}` : ''}.`,
    `Source language: ${!sourceLang || sourceLang === 'auto' ? 'detect it' : sourceLang}.`,
  ];
  if (memory.profile) lines.push(`Character of this work, as you came to know it (keep it on every page):\n${memory.profile}`);
  if (memory.looks?.length) lines.push(`Colours the reader ties to this work's people:\n${memory.looks.map((l) => `- ${l.name} [${l.kind}]: ${l.color}${l.accent ? ` with ${l.accent}` : ''}${l.look ? `, ${l.look}` : ''}`).join('\n')}`);
  if (memory.style) lines.push(`Style of the Arabic team that translated the earlier chapters (match it):\n${memory.style}`);
  if (memory.terms.length) lines.push(`Glossary (use exactly):\n${memory.terms.map((t) => `- ${t.term} → ${t.arabic}${t.kind ? ` [${t.kind}]` : ''}${t.note ? ` (${t.note})` : ''}`).join('\n')}`);
  if (memory.characters.length) lines.push(`Characters:\n${memory.characters.map((c) => `- ${c.name} → ${c.arabic}${c.gender && c.gender !== 'unknown' ? `, ${c.gender}` : ''}${c.voice ? `, speaks: ${c.voice}` : ''}${c.presence ? `, always lettered ${c.presence}` : ''}`).join('\n')}`);
  if (memory.summaries.length) lines.push(`Story so far in this chapter:\n${memory.summaries.map((s) => `- ${s}`).join('\n')}`);
  if (memory.recent.length) lines.push(`Last translated lines (keep continuity):\n${memory.recent.map((r) => `- ${r.speaker ?? '?'}: ${r.arabic}`).join('\n')}`);
  if (before?.length) lines.push(`Original lines just before the first page below (context only, do not translate):\n${before.map((s) => `- ${JSON.stringify(readableCase(s))}`).join('\n')}`);
  return lines.join('\n\n');
}

/**
 * جسم نداء `/v1/responses` لمجموعة صفحات. `asked`: ‏`[{ i, page, region }]`.
 * نقطة الكاش صريحة بعد التعليمات وحدها: ما بعدها لا يُدفع له سعر كتابة الكاش.
 */
export function lunaRequestBody({ asked, context, memory, effort = 'low', tier = null, model = LUNA_MODEL, note = '', drafts = null }) {
  const relevant = relevantMemory(memory, asked.map((a) => a.region.source));
  const content = [{ type: 'input_text', text: contextOf({ ...context, memory: relevant }) }];
  let page = null;
  let lines = [];
  const flush = () => {
    if (page) content.push({ type: 'input_text', text: `PAGE ${page.number}\n${lines.join('\n')}` });
    lines = [];
  };
  const names = [...relevant.terms.filter((t) => ['name', 'place', 'organization'].includes(t.kind)).map((t) => t.term), ...relevant.characters.map((c) => c.name)].filter((n) => /\p{Ll}/u.test(n));
  for (const a of asked) {
    if (a.page !== page) {
      flush();
      page = a.page;
      if (page.image) content.push({ type: 'input_image', image_url: page.image, detail: 'high' });
    }
    lines.push(`${a.i} [${a.region.kind === 'speech' ? 'bubble' : a.region.kind}${a.region.conf < 0.8 && !page.image ? '?' : ''}] @${a.region.box?.[0] ?? 0},${a.region.box?.[1] ?? 0}: ${JSON.stringify(readableCase(a.region.source, names))}${drafts ? ` ⇒ (${drafts.get(a.i)?.kind}, ${drafts.get(a.i)?.mood}) ${JSON.stringify(drafts.get(a.i)?.arabic ?? '')}` : ''}`);
  }
  flush();
  content.push({ type: 'input_text', text: drafts ? `Review the regions above.${LUNA_REVIEW_NOTE}` : `Translate every region above.${note}` });
  return {
    model,
    input: [
      { role: 'developer', content: [{ type: 'input_text', text: LUNA_STREAM_PROMPT, prompt_cache_breakpoint: { mode: 'explicit' } }] },
      { role: 'user', content },
    ],
    prompt_cache_options: { mode: 'explicit' },
    reasoning: { effort },
    text: { format: { type: 'json_schema', name: 'chapter_stream', schema: LUNA_STREAM_SCHEMA, strict: true } },
    max_output_tokens: 24000,
    store: false,
    stream: true,
    stream_options: { include_obfuscation: false },
    ...(tier ? { service_tier: tier } : {}),
  };
}

// ───────────── التكلفة ─────────────

/**
 * قيس (30 ديسمبر 2026): fast ضعف السعر ونحو ضعفي سرعة التوليد، فهي للصفحة التي تُقرأ الآن وحدها. وflex بنصف
 * السعر وزمن قريب من العادية على 22 صفحة، فهي للمقدّمة. الباقي عادي: توازيه يغني عن السرعة.
 */
export const lunaTierOf = ({ urgent = false, background = false } = {}) => (background ? 'flex' : urgent ? 'fast' : null);

/** تكلفة ردّ واحد بالدولار من توكناته الفعلية وطبقة خدمته كما قالها المزوّد. */
export function lunaCostOf(usage, tier = null) {
  if (!usage) return 0;
  const n = (v) => Math.max(0, Number(v) || 0);
  const input = n(usage.input_tokens);
  const cached = Math.min(input, n(usage.input_tokens_details?.cached_tokens));
  const written = Math.min(input - cached, n(usage.input_tokens_details?.cache_write_tokens));
  const P = LUNA_PRICE_PER_M;
  return ((input - cached - written) * P.input + cached * P.cached + written * P.cacheWrite + n(usage.output_tokens) * P.output) * (TIER_FACTOR[tier] ?? 1) / 1_000_000;
}

/** بث انقطع قبل أن يصل عدّاده: تقدير من الحروف، فلا يمر الصرف بلا تسجيل. */
function estimatedUsage(inputChars, images, outputChars) {
  return { input_tokens: Math.ceil(inputChars / 3) + images * 1500, output_tokens: Math.ceil(outputChars / 2.4) };
}

// ───────────── محلّل البث ─────────────

const DELTA = 'response.output_text.delta';

/**
 * قارئ SSE لرد OpenAI. لا يفكّ JSON لكل قطعة: يقصّ حقل `delta` وحده، فمعالجة الخادم
 * تبقى ضمن 10 مللي ثانية للطلب. الأحداث الأخرى تُفكّ فقط إن كانت نهاية أو خطأ.
 */
export function createSseReader({ onText, onEnd }) {
  let buffer = '';
  let event = '';
  const line = (text) => {
    if (text.startsWith('event:')) { event = text.slice(6).trim(); return; }
    if (!text.startsWith('data:')) { if (!text) event = ''; return; }
    if (event === DELTA || (!event && text.includes(`"type":"${DELTA}"`))) {
      const at = text.indexOf('"delta":');
      const open = at < 0 ? -1 : text.indexOf('"', at + 8);
      if (open >= 0) {
        let close = open + 1;
        let escaped = false;
        for (; close < text.length; close++) {
          const c = text.charCodeAt(close);
          if (c === 92) { escaped = true; close++; } else if (c === 34) break;
        }
        try { onText(escaped ? JSON.parse(text.slice(open, close + 1)) : text.slice(open + 1, close)); } catch { /* قطعة تالفة */ }
      }
      return;
    }
    const name = event || (/"type":\s*"([\w.]+)"/.exec(text)?.[1] ?? '');
    if (!/^(?:response\.(?:completed|incomplete|failed|refusal\.done)|error)$/.test(name)) return;
    let data = null;
    try { data = JSON.parse(text.slice(5)); } catch { /* سطر ناقص */ }
    if (data) onEnd(name, data);
  };
  return {
    push(chunk) {
      buffer = buffer ? buffer + chunk : chunk;
      let from = 0;
      for (let nl = buffer.indexOf('\n', from); nl >= 0; nl = buffer.indexOf('\n', from)) {
        line(buffer.charCodeAt(nl - 1) === 13 ? buffer.slice(from, nl - 1) : buffer.slice(from, nl));
        from = nl + 1;
      }
      if (from) buffer = buffer.slice(from);
    },
    end() { if (buffer) { line(buffer); buffer = ''; } },
  };
}

/**
 * محلّل تدريجي لـ`{"key":[{…},"…"],…}`: يبلّغ عن كل عنصر (كائن أو نص) لحظة إغلاقه، ويمرّ على
 * كل حرف مرة واحدة. عنصر ناقص (بث مقطوع) لا يخرج أبدًا.
 */
export function createItemScanner(onItem, onClose = () => {}) {
  let text = '';
  let at = 0;
  let depth = 0;
  let start = -1;
  let inString = false;
  let stringFrom = 0;
  let key = '';
  const emit = (from) => {
    let value = null;
    try { value = JSON.parse(text.slice(from, at + 1)); } catch { /* عنصر تالف */ }
    text = text.slice(at + 1);
    at = -1;
    start = -1;
    if (value) onItem(key, value);
  };
  return (piece) => {
    text += piece;
    for (; at < text.length; at++) {
      const c = text.charCodeAt(at);
      if (inString) {
        if (c === 92) { if (at + 1 >= text.length) return; at++; } else if (c === 34) {
          inString = false;
          if (depth === 1) key = text.slice(stringFrom, at);
          else if (depth === 2) emit(stringFrom - 1);
        }
        continue;
      }
      if (c === 34) { inString = true; stringFrom = at + 1; }
      else if (c === 123 || c === 91) { if (c === 123 && depth === 2) start = at; depth++; }
      else if (c === 125 || c === 93) {
        depth--;
        if (c === 125 && depth === 2 && start >= 0) emit(start);
        else if (c === 93 && depth === 1) onClose(key);
      }
    }
  };
}

// ───────────── وصفة اللحظة ─────────────

const hexOf = (v) => { const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(String(v ?? '').trim()); return m ? `#${(m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]).toLowerCase()}` : null; };
const within = (v, low, high) => (Number.isFinite(Number(v)) ? Math.round(Math.min(high, Math.max(low, Number(v))) * 100) / 100 : null);
const hasWord = (text, wordy) => new RegExp(`(?<![\\p{L}\\p{M}])${escapeRegex(wordy)}(?![\\p{L}\\p{M}])`, 'u').test(text);

/** وصفة داخل الحدود، أو null إن لم يبق فيها قرار. ما لا يُعرف يُهمل وحده. */
export function cleanRecipe(raw, arabic, why, weight, looks = []) {
  if (!raw || !arabic) return null;
  // لون الهوية من طابع العمل لا من ذاكرة النموذج: الاسم له، والدرجة ثابتة في العمل كله
  const worn = raw.wears ? looks.find((l) => l.name.toLowerCase() === String(raw.wears).toLowerCase()) : null;
  const chosen = (Array.isArray(raw.ink) ? raw.ink : []).map(hexOf).filter(Boolean).slice(0, 2);
  const ink = worn && chosen.length < 2 ? [worn.color] : chosen;
  const fx = [];
  for (const f of Array.isArray(raw.fx) ? raw.fx : []) {
    const amt = within(f?.amt, 0, 1);
    // أثر واحد، والتوهج وحده يجوز معه إلا مع الدخان: كلاهما هالة
    const pair = (a, b) => [a, b].includes('glow') && a !== b && ![a, b].includes('smoke');
    if (!RECIPE_FX.includes(f?.k) || !amt || fx.length === 2 || (fx.length === 1 && !pair(fx[0].k, f.k))) continue;
    fx.push({ k: f.k, amt, ...(hexOf(f.color) ? { color: hexOf(f.color) } : {}) });
  }
  const sizes = Array.isArray(raw.grow) && raw.grow.length === 2 ? raw.grow.map((v) => within(v, 0.8, 1.5)) : null;
  const grow = sizes && sizes.every((v) => v !== null) && !(sizes[0] === 1 && sizes[1] === 1) ? sizes : null;
  const hitWord = trimmed(raw.hit, 40)?.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}\p{M}]+$/gu, '') ?? null;
  const hit = hitWord && hasWord(arabic, hitWord) ? hitWord : null;
  const edge = !fx.length && RECIPE_EDGES.includes(raw.edge) ? raw.edge : 'clean';
  const [lean, rise] = [within(raw.lean, -12, 12) ?? 0, within(raw.rise, -8, 8) ?? 0];
  if (!ink.length && !fx.length && !grow && !hit && edge === 'clean' && !lean && !rise) return null;
  return { why, weight, ink, flow: raw.flow === 'down' ? 'down' : 'across', edge, fx, grow, hit, lean, rise };
}

/** لحظة كما أعادها المخرج، أو null: وزن دون الحد، أو لا سطر صالح فيها. `arabicOf(i)`: نص السطر. */
export function cleanMoment(raw, arabicOf, looks = []) {
  const weight = within(raw?.weight, 1, 10) ?? 0;
  if (weight < MOMENT_WEIGHT) return null;
  const why = trimmed(raw.why, 80) ?? '';
  const lines = new Map();
  for (const line of Array.isArray(raw.lines) ? raw.lines : []) {
    const recipe = cleanRecipe(line, arabicOf(line?.i), why, weight, looks);
    if (recipe && !lines.has(line.i)) lines.set(line.i, recipe);
  }
  return lines.size ? { why, weight, lines } : null;
}

// ───────────── المجموعة: نداء، إعادة للناقص، تصحيح God ─────────────

const SILENT = ['sfx', 'credit', 'sign'];
const trimmed = (v, max = 2000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** علامات عربية، ونقاط ثلاث في حرف واحد ملتصق بما قبله، وسطر واحد: التفاف الأسطر عمل الرسم. */
export function tidyArabic(value, layers = false) {
  if (!value) return value;
  return value
    .replace(layers ? /[^\S\n]+/g : /\s+/g, ' ').replace(/ـ/g, '')
    .replace(/\.{2,}/g, '…').replace(/ +…/g, '…')
    .replace(/\?/g, '؟').replace(/;/g, '؛')
    .replace(/,(?!\d)/g, '،')
    .replace(/ +([،؛؟!])/g, '$1')
    // «أيها» لا تدخل إلا على معرّف بأل: «أيها قائد الطائفة» ← «يا قائد الطائفة»
    .replace(/(?<!\p{L})أيت?ها (?=\p{L})(?!ال|لل)/gu, 'يا ');
}

/** «*كلمة*» في العربي = كلمة تثقل وحدها. النص يخرج نظيفًا، وكلمة واحدة على الأكثر. */
export function splitEmphasis(value) {
  if (!value?.includes('*')) return { arabic: value, emphasis: [] };
  const word = /\*([^*]+)\*/.exec(value)?.[1]?.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}\p{M}]+$/gu, '') ?? '';
  return { arabic: value.replace(/\*/g, ''), emphasis: word ? [word] : [] };
}

/** رفض المزوّد بكلامنا. رصيد منتهٍ وضغط عابر كلاهما 429 عندهم، ولا يستويان. */
export function lunaError(status, body) {
  const e = body?.error ?? body?.response?.error ?? {};
  if (e.code === 'insufficient_quota' || e.type === 'insufficient_quota') return { status: 402, error: 'no_credit' };
  if (status === 429 || e.code === 'rate_limit_exceeded') return { status: 429, error: 'busy' };
  if (status === 401 || status === 403) return { status: 503, error: 'translation_not_configured' };
  if (status === 400) return { status: 422, error: 'rejected' };
  return { status: 502, error: 'upstream' };
}

/**
 * مجموعة صفحات من الفصل نفسه، بنداء واحد مبثوث.
 *
 * - `pages`: ‏`[{ key, number, regions: [{ id, source, kind, box }], saved?: [منطقة], image?: dataUrl }]`.
 *   صفحة لها `saved` يُسأل عن ناقصها وحده.
 * - `call(body)`: ‏`{ status, chunks: AsyncIterable<string> }` أو `{ status, error: جسم الخطأ }`. المضيف والمفتاح عنده.
 * - `onRegion(key, { id, arabic, kind })`: لحظة اكتمال كل فقاعة.
 *
 * يرجع `{ pages: Map(key → { regions, summary } | { status, error }), terms, characters, usd, model, perf }`.
 */
export async function runLunaGroup({ pages, context, memory, effort, tier, model = LUNA_MODEL, review = false, call, onRegion = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), clock = () => Date.now() }) {
  const began = clock();
  const all = [];
  for (const page of pages) {
    const have = new Set((page.saved ?? []).filter((r) => r.arabic !== null || SILENT.includes(r.kind)).map((r) => r.id));
    for (const region of page.regions) if (!have.has(region.id)) all.push({ i: all.length + 1, page, region });
  }
  const answers = new Map();
  // «…» و«?!» بلا كلام: تبقى كما رُسمت، ولا يُسأل عنها ولا تُعدّ ناقصة
  for (const a of all) if (!/[\p{L}\p{N}]/u.test(a.region.source)) answers.set(a.i, { kind: 'sign', mood: 'calm', arabic: null, emphasis: [], source: null });
  /** فقاعات ردّ عنها النموذج بفراغ صريح (لا بث انقطع قبلها). */
  const blank = new Set();
  /** أصوات متكلمي هذه الصفحات كما سمعها المحرّر: lord أو inhuman. */
  const presences = [];
  /** ومن قال كل سطر منها: التفاصيل السريعة تنسى المتكلم أحيانًا. */
  const spoken = new Map();
  /** لحظة واحدة لكل دفعة على الأكثر، من نظرة المخرج. */
  let moment = null;
  /** أقوى موضع في الصفحات ووزنه، ولو لم يبلغ أن يكون لحظة: للقياس. */
  let weighed = null;
  const details = new Map();
  const summaries = new Map();
  const terms = [];
  const characters = [];
  let usd = 0;
  let servedModel = null;
  let calls = 0;
  let firstRegionMs = null;
  let linesMs = null;

  const godOk = (a, hit) => validateGodTranslation(a.region.source, hit.arabic) && validateGodTranslation(hit.source ?? '', hit.arabic);
  const emit = (a, hit) => {
    firstRegionMs ??= Math.max(0, clock() - began);
    linesMs = Math.max(0, clock() - began);
    onRegion(a.page.key, { id: a.region.id, arabic: hit.arabic, kind: hit.kind, mood: hit.mood, emphasis: hit.emphasis });
  };

  /** آخر كلمة ليست كلمته بل كلمة جار قريب = الترقيم انزلق، والعربي لغيره. تصحيح OCR لا يطابق جارًا فيمر. */
  const drifted = (a, last) => {
    const got = lastWord(last);
    if (!got || got === lastWord(a.region.source)) return false;
    return all.some((b) => b !== a && Math.abs(b.i - a.i) <= 4 && lastWord(b.region.source) === got);
  };

  async function ask(asked, { note = '', replace = false, drafts = null, onLines = () => {} } = {}) {
    const byNumber = new Map(asked.map((a) => [a.i, a]));
    const body = lunaRequestBody({ asked, context, memory, effort: drafts ? 'low' : effort, tier, model, note, drafts });
    calls++;
    let response;
    try { response = await call(body); } catch { return { status: 502, error: 'upstream' }; }
    if (response.status !== 200 || !response.chunks) return { ...lunaError(response.status, response.error), http: response.status < 500 };
    let end = null;
    let refused = false;
    let outputChars = 0;
    const seen = new Set();
    const scan = createItemScanner((key, raw) => {
      const item = key === 'lines' ? parseLine(String(raw)) : raw;
      if (!item || (drafts ? !['lines', 'cast', 'inner', 'direction'].includes(key) : ['direction', 'cast', 'inner'].includes(key))) return;
      if (key === 'lines') {
        const a = byNumber.get(item.i);
        if (!a || seen.has(item.i)) return;
        seen.add(item.i);
        if (drifted(a, item.last)) return;
        let kind = LUNA_KINDS.includes(item.kind) ? item.kind : 'speech';
        // جملة كاملة وُسمت مؤثرًا (قيس مرة من 646): تُعامل كلامًا سقط، فيُسأل عنها
        if (kind === 'sfx' && (a.region.source.match(/[A-Za-z]{2,}/g) ?? []).length >= 4) kind = 'speech';
        const mood = LUNA_MOODS.includes(item.mood) ? item.mood : 'calm';
        const hit = { kind, mood, ...splitEmphasis(kind === 'sfx' || kind === 'credit' ? null : tidyArabic(trimmed(item.arabic), mood === 'title')), source: null };
        // من لا يخاطب أحدًا يحدّث نفسه
        if (hit.kind === 'speech' && item.who.endsWith('n')) hit.kind = 'thought';
        // كلام بلا عربي (أو فاصلة وحدها) ليس جوابًا: يبقى ما قبله ويُسأل عنه وحده
        if (hit.arabic && !/[\p{L}\p{N}]/u.test(hit.arabic)) hit.arabic = null;
        if (hit.arabic === null && !SILENT.includes(kind)) { blank.add(item.i); return; }
        if (replace && hit.arabic === null) return;
        if (drafts) hit.source = answers.get(item.i)?.source ?? null;
        answers.set(item.i, hit);
        // عبارة ممنوعة لا تُعرض ثم تُصحّح: تنتظر تصحيحها
        if (!replace && godOk(a, hit)) emit(a, hit);
      } else if (key === 'details') { if (byNumber.has(item.i)) details.set(item.i, item); }
      else if (key === 'new_terms') { if (terms.length < 40) terms.push(item); }
      else if (key === 'characters') { if (characters.length < 20) characters.push(item); }
      else if (key === 'inner') { const hit = byNumber.has(item.i) ? answers.get(item.i) : null; if (hit?.kind === 'speech') answers.set(item.i, { ...hit, kind: 'thought' }); }
      else if (key === 'cast') { if (trimmed(item.name) && ['lord', 'inhuman'].includes(item.presence) && presences.length < 12) { presences.push({ name: trimmed(item.name, 120), presence: item.presence }); for (const i of Array.isArray(item.lines) ? item.lines : []) if (byNumber.has(i)) spoken.set(i, trimmed(item.name, 120)); } }
      else if (key === 'direction') { if (!moment) moment = cleanMoment(item, (i) => (byNumber.has(i) ? answers.get(i)?.arabic ?? null : null), memory?.looks); weighed ??= { why: trimmed(item.why, 80), weight: Number(item.weight) || 0 }; }
      else if (key === 'summaries' && !summaries.has(item.page)) summaries.set(item.page, trimmed(item.text, 600));
    }, (key) => { if (key === 'lines') onLines(); });
    const sse = createSseReader({
      onText: (piece) => { outputChars += piece.length; scan(piece); },
      onEnd: (name, data) => {
        if (name === 'response.refusal.done') refused = true;
        else end = { name, data };
      },
    });
    try {
      for await (const chunk of response.chunks) sse.push(chunk);
      sse.end();
    } catch { /* انقطع المزوّد: ما اكتمل باقٍ */ }
    const final = end?.data?.response ?? null;
    if (final?.model) servedModel = final.model;
    const images = asked.reduce((set, a) => (a.page.image ? set.add(a.page) : set), new Set()).size;
    const inputChars = body.input.reduce((n, m) => n + m.content.reduce((k, c) => k + (c.text?.length ?? 0), 0), 0);
    usd += final?.usage
      ? lunaCostOf(final.usage, final.service_tier ?? tier)
      : lunaCostOf(estimatedUsage(inputChars, images, outputChars), tier);
    if (final?.incomplete_details?.reason === 'content_filter') refused = true;
    if (refused) return { status: 422, error: 'refused' };
    if (end?.name === 'error' || end?.name === 'response.failed') return lunaError(502, end.data);
    return null;
  }

  /** نصف جملة بقي بلا عربي لأن جاره أخذ معناها كله: يُسأل عنهما معًا، فيُقسم المعنى بينهما من جديد. */
  const withLeadIn = (list) => {
    const wanted = new Set(list);
    for (const a of list) {
      const lead = all[a.i - 2];
      if (lead && lead.page === a.page && answers.has(lead.i) && !/[.!?…。！？]["'”’)\]]*\s*$/u.test(lead.region.source.trim())) wanted.add(lead);
    }
    return all.filter((a) => wanted.has(a));
  };
  /** «في معارك لا تُحصى،» لمربع، ولا شيء لجاره «BATTLES,»: كلمات الأول تُقسم عليهما بنسبة أصلهما. */
  const splitFromLead = (a) => {
    const lead = withLeadIn([a]).find((b) => b.i === a.i - 1);
    const held = lead && answers.get(lead.i);
    const words = held?.arabic?.split(' ') ?? [];
    if (words.length < 2 || SILENT.includes(held.kind)) return;
    const share = lead.region.source.length / (lead.region.source.length + a.region.source.length);
    const cut = Math.min(words.length - 1, Math.max(1, Math.round(words.length * share)));
    const parts = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    [lead, a].forEach((b, n) => {
      const hit = { ...held, arabic: parts[n], emphasis: held.emphasis.filter((w) => parts[n].includes(w)), source: null };
      answers.set(b.i, hit);
      if (godOk(b, hit)) emit(b, hit);
    });
  };
  const missing = () => all.filter((a) => a.region.source.trim() && !answers.has(a.i));
  for (const a of all) if (answers.has(a.i)) emit(a, answers.get(a.i));
  const speaking = missing();
  /**
   * ما بعد العربي الأول، ويبدأ لحظة انتهاء الأسطر لا بعد التفاصيل: ما سقط يُسأل عنه وحده مرة،
   * ثم النصف الذي أصر النموذج على ضمه إلى جاره يُقسم هنا، ثم نظرة المحرّر.
   */
  async function second(pause = 0) {
    const left = withLeadIn(missing());
    let failed = null;
    if (left.length) {
      if (pause) await sleep(pause);
      failed = await ask(left, { note: LUNA_RETRY_NOTE });
      for (const a of missing()) if (blank.has(a.i)) splitFromLead(a);
    }
    const drafted = all.filter((a) => answers.get(a.i)?.arabic);
    if (review && !failed && drafted.length) await ask(drafted, { replace: true, drafts: new Map(answers) });
    return failed;
  }
  let following = null;
  let failure = speaking.length ? await ask(speaking, { onLines: () => { following ??= second(); } }) : null;
  // مرة واحدة: ما سقط، أو انقطع قبله البث، أو رد 5xx (504 عابر قيس فعلًا). رفض أو مفتاح أو رصيد لا تحله إعادة
  const hopeless = failure && (failure.http || failure.status !== 502);
  if (following || !hopeless) {
    const again = await (following ?? second(failure ? 400 : 0));
    if (!missing().length) failure = null; else failure ??= again;
  }
  for (const [i, d] of details) { const hit = answers.get(i); if (hit) hit.source = trimmed(d.source); }
  const invalid = all.filter((a) => answers.has(a.i) && !godOk(a, answers.get(a.i)));
  if (invalid.length) {
    const before = new Map(invalid.map((a) => [a.i, answers.get(a.i)]));
    await ask(invalid, { note: GOD_NOTE, replace: true });
    for (const a of invalid) {
      const old = before.get(a.i);
      const hit = { ...answers.get(a.i), source: old.source };
      hit.arabic = safeGodTranslation(`${a.region.source}\n${old.source ?? ''}`, hit.arabic);
      hit.emphasis = hit.emphasis.filter((word) => hit.arabic?.includes(word));
      answers.set(a.i, hit);
      emit(a, hit);
    }
  }

  /** النص قد يتغير بعد الوصفة (تصحيح God): الكلمة الضاربة تبقى إن بقيت في النص. */
  const recipeOf = (i, arabic) => {
    const recipe = moment?.lines.get(i);
    return recipe && arabic ? { ...recipe, hit: recipe.hit && hasWord(arabic, recipe.hit) ? recipe.hit : null } : null;
  };
  const out = new Map();
  for (const page of pages) {
    const got = new Map((page.saved ?? []).map((r) => [r.id, r]));
    let fresh = 0;
    for (const a of all) {
      if (a.page !== page) continue;
      const hit = answers.get(a.i);
      if (!hit) continue;
      fresh++;
      const d = details.get(a.i);
      got.set(a.region.id, {
        id: a.region.id, source: hit.source ?? a.region.source, kind: hit.kind, arabic: hit.arabic,
        speaker: spoken.get(a.i) ?? trimmed(d?.speaker, 120), mood: hit.mood, emphasis: hit.emphasis,
        ...(recipeOf(a.i, hit.arabic) ? { recipe: recipeOf(a.i, hit.arabic) } : {}),
      });
    }
    const regions = steadyVoices(page.regions.map((r) => got.get(r.id)).filter(Boolean), memory, presences);
    out.set(page.key, regions.length && (fresh || page.saved)
      ? { regions, summary: summaries.get(page.number) ?? null, fresh }
      : { status: failure?.status ?? 502, error: failure?.error ?? 'bad_output' });
  }
  return {
    pages: out, terms, characters, usd, model: servedModel, presences: heardIn([...out.values()].flatMap((p) => p.regions ?? []), presences),
    moment: moment ? { why: moment.why, weight: moment.weight, fx: [...moment.lines.values()].some((r) => r.fx.length > 0) } : null,
    weighed,
    perf: { providerNetworkMs: Math.max(0, clock() - began), firstRegionMs, linesMs, calls },
  };
}

// ───────────── طابع العمل ─────────────

/** عوالم الأعمال، وتقابلها حزم الخطوط عند الخطّاط. */
export const LUNA_GENRES = ['murim', 'hunter', 'fantasy', 'royal', 'horror', 'school', 'romance', 'comedy', 'crime', 'scifi', 'modern'];
const PROFILE_PROMPT = `You are the lead editor of an Arabic comic translation team, writing the one short note every translator of this work will read before each page, so that a sword epic never sounds like a school comedy. You receive lines from the work with their Arabic so far. Judge this work, not its genre in general: what is particular to it.
- genre: the closest world.
- world: one short Arabic sentence: where we are and what the stakes feel like.
- narrator: one short Arabic sentence on how its narration should sound (rhythm, distance, warmth or cold), with nothing generic.
- register: one short Arabic sentence on how people speak here: formality, how titles and address work, how rough the insults run. Always فصحى, never dialect.
- voices: up to eight named characters (name exactly as in the character list, in its original spelling) whose way of speaking is clear from the lines, each in three to eight Arabic words (بارد مقتضب، يسخر حين يخاف). Leave out anyone you cannot judge. presence: how a human letterer would hear them in every line: plain for nearly everyone, heroes included; lord for a true villain or someone before whom the others lower their eyes; inhuman for a monster, spirit or machine.
- quiet: true only for a restrained, everyday drama (illness, family, grief, slow life) whose letters should never change face, so that the words do all the work; false for anything with battles, powers, comedy or spectacle.
If an earlier note is given, refine it; keep what still holds.`;
const PROFILE_SCHEMA = strictObject({
  genre: { type: 'string', enum: [...LUNA_GENRES] }, world: { type: 'string' }, narrator: { type: 'string' }, register: { type: 'string' },
  voices: listOf({ name: { type: 'string' }, voice: { type: 'string' }, presence: { type: 'string', enum: ['plain', 'lord', 'inhuman'] } }),
  quiet: { type: 'boolean' },
});

/** نداء خلفي يرجع JSON واحدًا كاملًا. `value` فارغة إن تعذّر، والكلفة مسجّلة في الحالين. */
async function askJson({ prompt, content, name, schema, images = 0, tier, model, call }) {
  let response;
  try {
    response = await call({
      model, store: false, stream: true, stream_options: { include_obfuscation: false }, reasoning: { effort: 'low' }, max_output_tokens: 3000,
      input: [{ role: 'developer', content: [{ type: 'input_text', text: prompt }] }, { role: 'user', content }],
      prompt_cache_options: { mode: 'explicit' },
      text: { format: { type: 'json_schema', name, schema, strict: true } },
      ...(tier ? { service_tier: tier } : {}),
    });
  } catch { return { usd: 0, value: null }; }
  if (response.status !== 200 || !response.chunks) return { usd: 0, value: null };
  let json = '';
  let final = null;
  const sse = createSseReader({ onText: (piece) => { json += piece; }, onEnd: (_name, data) => { final = data.response ?? final; } });
  try { for await (const chunk of response.chunks) sse.push(chunk); sse.end(); } catch { /* يُعاد في دفعة لاحقة */ }
  const chars = prompt.length + content.reduce((n, c) => n + (c.text?.length ?? 0), 0);
  const usd = final?.usage ? lunaCostOf(final.usage, final.service_tier ?? tier) : lunaCostOf(estimatedUsage(chars, images, json.length), tier);
  let value = null;
  try { value = JSON.parse(json); } catch { /* مقطوع */ }
  return { usd, value };
}

/**
 * يبني طابع العمل من صفحات تُرجمت: `lines` ‏`[{ source, arabic }]`. يُنادى في الخلفية بعد أول دفعة، ثم مرة
 * كلما كثرت الصفحات. يرجع `{ genre, notes, voices, usd }`، أو `{ usd }` وحده إن تعذّر.
 */
export async function buildLunaProfile({ title, lines, earlier = null, characters = [], tier = null, model = LUNA_MODEL, call }) {
  const text = [
    `Work: ${title ?? 'unknown'}.`,
    earlier ? `Earlier note:\n${earlier}` : null,
    characters.length ? `Characters: ${characters.map((c) => `${c.name} (${c.arabic}${c.gender && c.gender !== 'unknown' ? `, ${c.gender}` : ''})`).join('، ')}` : null,
    `Lines:\n${lines.slice(0, 80).map((l) => `- ${JSON.stringify(readableCase(l.source))} ⇒ ${l.arabic}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');
  const { usd, value: p } = await askJson({ prompt: PROFILE_PROMPT, content: [{ type: 'input_text', text }], name: 'work_character', schema: PROFILE_SCHEMA, tier, model, call });
  if (!p) return { usd };
  const notes = [['العالم', p.world], ['الراوي', p.narrator], ['الكلام', p.register]].flatMap(([name, value]) => (trimmed(value, 220) ? [`- ${name}: ${trimmed(value, 220)}`] : [])).join('\n');
  if (!notes) return { usd };
  return {
    usd, notes, genre: LUNA_GENRES.includes(p.genre) ? p.genre : null,
    voices: (p.voices ?? []).slice(0, 8).flatMap((v) => (trimmed(v.name, 120) && trimmed(v.voice, 120) ? [{ name: characters.find((c) => sameName(c.name, v.name) || sameName(c.arabic, v.name))?.name ?? trimmed(v.name, 120), voice: trimmed(v.voice, 120), presence: ['lord', 'inhuman'].includes(v.presence) ? v.presence : null }] : [])),
    quiet: p.quiet === true,
  };
}

// ───────────── هوية بصرية: لون كل شخصية وعائلة ─────────────

const LOOKS_PROMPT = `You are the art director of an Arabic comic translation team, learning one work so its letters can wear its people's colours. You receive a few small pages with their lines. Report the people, families and factions this reader will keep meeting whose colour the story itself has fixed: the robe, the hair, the aura, the crest they are drawn with, or what the words say of them.
- name: exactly as it is written in the lines or in the character list. A figure you cannot tie to a name with confidence (by who is addressed, who answers, who is shown while speaking) is left out: never invent a name and never describe someone in place of one.
- kind: person, family or faction. When a colour belongs to a whole house or uniform, report the house.
- color: the hex you actually see on them in plain light, as if sampled from the page: not the colour of the lighting, the background or a sound effect. accent: a second colour that is always with them, or null.
- look: what a reader would recognise them by, in at most six Arabic words.
- basis: art when you see the colour on the page, text when only the words say it. Black and white pages show no colours: there only the words count.
- sure: 1 to 10. Below 7, leave it out.
Skin, plain black hair and ordinary school or office clothes identify nobody. You may be given what is already known: return only what is new, or a colour now seen in the art that was only read in the text before. Empty is a fine answer.`;
const LOOKS_SCHEMA = strictObject({ looks: listOf({
  name: { type: 'string' }, kind: { type: 'string', enum: ['person', 'family', 'faction'] }, color: { type: 'string' }, accent: nullable('string'), look: { type: 'string' },
  basis: { type: 'string', enum: ['art', 'text'] }, sure: { type: 'integer' },
}) });
export const LOOKS_MAX_PAGES = 4;
const MAX_LOOKS = 24;

/** يقرأ هوية الشخصيات من صفحات مصغّرة قليلة: `pages` ‏`[{ image: dataUrl, lines: [نص أصلي] }]`. يرجع `{ usd, looks }`. */
export async function readLunaLooks({ title, pages, characters = [], known = [], tier = null, model = LUNA_MODEL, call }) {
  const names = characters.map((c) => c.name);
  const content = [{ type: 'input_text', text: [
    `Work: ${title ?? 'unknown'}.`,
    names.length ? `Characters met so far: ${characters.map((c) => `${c.name}${c.gender && c.gender !== 'unknown' ? ` (${c.gender})` : ''}`).join(', ')}.` : null,
    known.length ? `Already known:\n${known.map((l) => `- ${l.name} [${l.kind}]: ${l.color} (${l.basis})`).join('\n')}` : null,
  ].filter(Boolean).join('\n\n') }];
  for (const page of pages.slice(0, LOOKS_MAX_PAGES)) {
    content.push({ type: 'input_image', image_url: page.image, detail: 'low' });
    content.push({ type: 'input_text', text: `Lines on this page, in order:\n${page.lines.map((l) => `- ${JSON.stringify(readableCase(l, names))}`).join('\n')}` });
  }
  const result = await askJson({ prompt: LOOKS_PROMPT, content, name: 'work_looks', schema: LOOKS_SCHEMA, images: Math.min(pages.length, LOOKS_MAX_PAGES), tier, model, call });
  const looks = [];
  for (const l of result.value?.looks ?? []) {
    const name = trimmed(l.name, 120);
    const color = hexOf(l.color);
    if (!name || !color || !(l.sure >= 7)) continue;
    looks.push({ name, kind: ['family', 'faction'].includes(l.kind) ? l.kind : 'person', color, accent: hexOf(l.accent), look: trimmed(l.look, 80) ?? '', basis: l.basis === 'art' ? 'art' : 'text' });
  }
  return { usd: result.usd, looks };
}

/** الصفحات التي تُعرّف بالناس أكثر من غيرها: متكلمون بأسمائهم، وأسماء معروفة في الكلام. `[{ key, regions }]` ← مفاتيح. */
export function pagesWorthALook(pages, characters = []) {
  const names = characters.map((c) => squash(c.name)).filter((n) => n.length > 2);
  return pages.map(({ key, regions }) => {
    const said = squash(regions.map((r) => r.source).join(' '));
    return { key, score: new Set(regions.map((r) => r.speaker).filter(Boolean)).size * 2 + names.filter((n) => said.includes(n)).length };
  }).filter((p) => p.score > 0).sort((a, b) => b.score - a.score).slice(0, LOOKS_MAX_PAGES).map((p) => p.key);
}

/** ما ثبت من الرسم لا يتغير أبدًا، وما عُرف من النص يحل محله ما رُئي في الرسم. */
export function mergeLooks(known, found) {
  const byName = new Map(known.map((l) => [l.name.toLowerCase(), l]));
  for (const look of found) {
    const was = byName.get(look.name.toLowerCase());
    if (was ? was.basis !== 'art' && look.basis === 'art' : byName.size < MAX_LOOKS) byName.set(look.name.toLowerCase(), was ? { ...look, name: was.name } : look);
  }
  return [...byName.values()];
}

// ───────────── المحفوظ لمن قرأ الصفحة بمحرك آخر ─────────────

const SAME_TEXT = 0.75;
/** نص أقصر من هذا تفرّقه علامته: «No!» ليست «No...». */
const TELLING_WORDS = 4;
/** كلمة تقلب المعنى: لا تُغتفر زيادتها ولا نقصها ولا تبدّلها، ولو تطابق الباقي كله. */
const TURNS_MEANING = /\p{N}|^(?:no|not|nor|none|never|nobody|nothing|without|cannot|(?:ca|wo|do|did|does|is|are|was|were|has|had|have|would|could|should|must|need|ai)nt)$|^(?:안|못)$|없|않|아니|ない|ません|不|没|無/u;

/** ما قيل في الفقاعة، كما تقارن به قراءتان لها. */
function utterance(source) {
  const text = String(source ?? '').normalize('NFKC').toLowerCase().replace(/(?<=\p{L})['’‘`](?=\p{L})/gu, '');
  const words = text.match(/[\p{L}\p{N}]+/gu) ?? [];
  const asks = /[?؟]/u.test(text);
  return { words, bag: new Set(words), joined: words.join(''), asks, tone: `${asks ? '?' : ''}${text.includes('!') ? '!' : ''}${/\.{2,}|⋯/u.test(text) ? '…' : ''}` };
}

/** الكلمة نفسها بحرف أخطأته القراءة (وحرفين في الطويلة). القصيرة لا تُغتفر: «he» و«she» حرف واحد. */
function misread(a, b) {
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 2) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] <= (Math.min(a.length, b.length) >= 8 ? 2 : 1);
}

/** 0 = فقاعتان مختلفتان، و1 = الكلام نفسه، وما بينهما قراءتان لكلام واحد. */
function sameBubble(a, b) {
  if (!a.words.length || a.asks !== b.asks) return 0;
  if (Math.min(a.words.length, b.words.length) < TELLING_WORDS) return a.joined === b.joined && a.tone === b.tone ? 1 : 0;
  if (a.joined === b.joined) return a.tone === b.tone ? 1 : 0.99;
  const shared = [...a.bag].filter((w) => b.bag.has(w)).length;
  const only = (x, y) => [...x.bag].filter((w) => !y.bag.has(w));
  const [mine, theirs] = [only(a, b), only(b, a)];
  // «0LD» قراءة خاطئة لـ«OLD»، لا رقم
  const slip = (w, others) => /\p{L}/u.test(w) && others.some((o) => /\p{L}/u.test(o) && w.replace(/0/g, 'o').replace(/1/g, 'l') === o.replace(/0/g, 'o').replace(/1/g, 'l'));
  if (mine.some((w) => TURNS_MEANING.test(w) && !slip(w, theirs)) || theirs.some((w) => TURNS_MEANING.test(w) && !slip(w, mine))) return 0;
  const [few, many] = mine.length <= theirs.length ? [mine, theirs] : [theirs, mine];
  // كلمة مكان كلمة: خطأ قراءة إن تقاربتا، وإلا فكلام آخر («my father» و«my mother»)
  if (!few.every((w) => many.some((o) => slip(w, [o]) || misread(w, o)))) return 0;
  const score = shared / (shared + mine.length + theirs.length);
  return score >= SAME_TEXT ? score * 0.98 : 0;
}

/** معرّف واحد = موضع واحد في الصورة: يكفي أن تتقارب القراءتان. ومعرّف صار لكلام لا صلة له به لا يعطيه عربيه. */
function samePlace(a, b, arabic) {
  // «…» القديمة بلا جواب: إن قُرئ مكانها كلام الآن فله أن يُترجم
  if (!a.words.length || a.joined === b.joined) return true;
  if (!b.words.length) return Boolean(arabic);
  const shared = [...a.bag].filter((w) => b.bag.has(w) || [...b.bag].some((o) => misread(w, o))).length;
  return shared * 2 >= Math.min(a.bag.size, b.bag.size);
}

/**
 * ما دُفع لهذه الصفحة، لمن يسمّي فقاعاتها بمعرّفات أخرى. المعرّف أولًا (موضع الفقاعة في الصورة نفسها)، ثم نصها، الأقرب
 * أولًا وبترتيب الصفحة. كل محفوظة لفقاعة واحدة. يرجع `regions` بمعرّفات الطلب وترتيبه، و`rest` ما لم يطلبه هذا الجهاز.
 */
export function matchSaved(asked, saved) {
  const said = (r) => (typeof r?.arabic === 'string' && r.arabic.trim() !== '') || (r?.arabic === null && SILENT.includes(r.kind));
  const left = new Set((saved ?? []).filter((r) => r && typeof r === 'object'));
  const found = new Map();
  const byId = new Map([...left].map((r) => [r.id, r]));
  for (const region of asked) {
    const hit = byId.get(region.id);
    if (hit && samePlace(utterance(region.source), utterance(hit.source), hit.arabic) && left.delete(hit)) found.set(region.id, hit);
  }
  const open = asked.filter((r) => !said(found.get(r.id))).map((region) => ({ region, text: utterance(region.source) }));
  const spare = [...left].filter(said).map((old) => ({ old, text: utterance(old.source) }));
  if (open.length && spare.length) {
    const pairs = open.flatMap((a, i) => spare.map((b, j) => ({ i, j, score: sameBubble(a.text, b.text) }))).filter((p) => p.score > 0);
    pairs.sort((p, q) => q.score - p.score || p.i - q.i || p.j - q.j);
    const taken = new Set();
    for (const { i, j } of pairs) {
      const [{ region }, { old }] = [open[i], spare[j]];
      if (taken.has(region.id) || !left.has(old)) continue;
      taken.add(region.id);
      left.delete(old);
      found.set(region.id, { ...old, id: region.id, source: region.source });
    }
  }
  // «…» بلا كلام: لا جواب لها يُنتظر، فلا تُبقي صفحة محفوظة ناقصة
  if (found.size) for (const { region, text } of open) if (!text.words.length && !found.has(region.id)) found.set(region.id, { id: region.id, source: region.source, kind: 'sign', arabic: null, speaker: null });
  return { regions: asked.flatMap((r) => found.get(r.id) ?? []), rest: spare.filter((s) => s.text.words.length && left.has(s.old)).map((s) => s.old) };
}

// ───────────── ثبات الصوت ─────────────

/** «Gwak» هو «Gwak Cheon»، و«Hollow King» هو «The Hollow King». جزء كامل من الاسم لا بضعة حروف منه. */
export function sameName(a, b) {
  const words = (s) => String(s ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter((w) => w !== 'the') ?? [];
  const [x, y] = [words(a), words(b)].sort((p, q) => p.length - q.length);
  return x.length > 0 && x.every((w) => y.includes(w));
}

const DOTS_END = /(?:\.{2,}|…)["'”’)\]]*\s*$/u;
const DOTS_START = /^\s*["'“‘([]*(?:\.{2,}|…)/u;
const SENTENCE_END = /[.!?…。！？]["'”’)\]]*\s*$/u;
const VOICED = new Set(['speech', 'thought', 'narration']);
/** ما يحل محله الصوت الثابت: حتى سخرية الشرير بصوته. الصراخ والانكسار والقسم انفعال يبقى. */
const UNDER_PRESENCE = new Set(['calm', 'menace', 'epic', 'playful', 'lord']);

/**
 * الشخصية نفسها في الحال نفسها بالخط نفسه عبر العمل: صوتها الثابت يغلب وسم السطر الواحد. ومن لم يثبت
 * صوته بعد لا يتقلب داخل الصفحة. ونصفا الجملة في فقاعتين بصوت واحد. وعمل هادئ لا يتغير خطه أصلًا.
 */
export function steadyVoices(regions, memory, cast = []) {
  // ما ثبت في العمل يسبق ما سُمع في هذه الصفحات
  const lasting = [...(memory?.characters ?? []).filter((c) => c.presence), ...cast];
  const tally = new Map();
  for (const r of regions) if (r.kind === 'speech' && r.speaker && ['calm', 'lord'].includes(r.mood)) tally.set(r.speaker, (tally.get(r.speaker) ?? 0) + (r.mood === 'lord' ? 1 : -1));
  const out = regions.map((r) => {
    if (r.kind !== 'speech' || !r.speaker) return r;
    const own = lasting.find((c) => sameName(c.name, r.speaker))?.presence;
    if (own) return UNDER_PRESENCE.has(r.mood) ? { ...r, mood: own } : r;
    return ['calm', 'lord'].includes(r.mood) ? { ...r, mood: tally.get(r.speaker) > 0 ? 'lord' : 'calm' } : r;
  });
  for (let n = 1; n < out.length; n++) {
    const [a, b] = [out[n - 1], out[n]];
    if (!VOICED.has(a.kind) || !VOICED.has(b.kind) || (a.speaker && b.speaker && a.speaker !== b.speaker)) continue;
    const split = DOTS_END.test(a.source) ? DOTS_START.test(b.source) : !SENTENCE_END.test(a.source);
    if (!split) continue;
    const mood = b.mood !== 'calm' ? b.mood : a.mood;
    out[n - 1] = { ...a, mood };
    out[n] = { ...b, kind: a.kind, mood };
  }
  if (!memory?.quiet) return out;
  return out.map(({ recipe: _none, ...r }) => ({ ...r, mood: ['system', 'title'].includes(r.mood) ? r.mood : 'calm', emphasis: r.mood === 'title' ? r.emphasis : [] }));
}

/** دليلان على صوت المتكلم: حكم المحرّر عليه، وسطوره نفسها (اثنان فأكثر بصوت واحد ولا سطر عادي بينها). */
function heardIn(regions, cast) {
  const moods = new Map();
  for (const r of regions) if (r.speaker && r.kind === 'speech' && r.arabic) moods.set(r.speaker, [...(moods.get(r.speaker) ?? []), r.mood]);
  const own = [...moods].flatMap(([name, list]) => ['inhuman', 'lord'].filter((v) => list.filter((m) => m === v).length >= 2 && !list.includes('calm')).map((presence) => ({ name, presence })));
  return [...cast, ...own.filter((o) => !cast.some((c) => sameName(c.name, o.name)))];
}
/** أول ما يثبت يبقى، إلا أن الكائن الجالس على عرش قد يُسمع أول مرة سيدًا: inhuman يغلب lord. */
export const settlePresence = (was, now) => (was === 'inhuman' || !now ? was ?? null : was === 'lord' && now !== 'inhuman' ? was : now);

// ───────────── توحيد الأسماء بين صفحات تُترجم متوازية ─────────────

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * دفعتان متوازيتان قد تكتبان الاسم نفسه بصيغتين. أول صيغة حُفظت تثبت، والثانية تُبدَّل
 * في نصها قبل الحفظ. الأسماء وحدها (شخصية، مكان، جهة): لا يتغير معها إعراب ولا تصريف.
 * `pairs`: ‏`[{ from, to }]`. يحفظ السوابق (و ف ب ك ل) ولا يمس جزءًا من كلمة أخرى.
 */
export function harmonizeRegions(regions, pairs) {
  const wanted = new Map(pairs.filter((p) => p.from && p.to && p.from !== p.to && p.from.length > 2).map((p) => [p.from, p.to]));
  if (!wanted.size) return regions;
  const names = [...wanted.keys()].sort((a, b) => b.length - a.length).map(escapeRegex).join('|');
  const pattern = new RegExp(`(?<![\\p{L}\\p{M}])([وف]?[بكل]?)(${names})(?![\\p{L}\\p{M}])`, 'gu');
  const swap = (text) => text.replace(pattern, (_, prefix, name) => prefix + wanted.get(name));
  return regions.map((r) => {
    if (!r.arabic) return r;
    const arabic = swap(r.arabic);
    if (arabic === r.arabic) return r;
    return { ...r, arabic, ...(r.emphasis ? { emphasis: r.emphasis.map(swap) } : {}), ...(r.lettering ? { lettering: normalizeLettering({ ...r.lettering, emphasis: (r.lettering.emphasis ?? []).map(swap) }, arabic) } : {}) };
  });
}
