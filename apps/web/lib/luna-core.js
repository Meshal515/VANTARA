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
/**
 * ما يُترك كما رسمه الرسام، بسببه (`region.left`): قرار لا نقص، فلا يُعاد. يكتبه النموذج في خانة النوع، ويصل العميل بنوع
 * يعرفه من قبل.
 */
const LEFT_KINDS = { sfx: ['sfx', 'effect'], logo: ['sign', 'logo'], decor: ['sign', 'decor'], watermark: ['credit', 'watermark'], credit: ['credit', 'credit'], sign: ['sign', 'decor'] };
/** سبب الترك لمنطقة صامتة، ولو حُفظت قبل أن يُكتب السبب. */
export const leftOf = (region) => (region?.arabic === null || region?.arabic === undefined ? region?.left ?? LEFT_KINDS[region?.kind]?.[1] ?? null : null);
/** وسم النبرة (العقد 5): يصل مع الفقاعة نفسها، والخطّاط يختار به الخط. أي قيمة أخرى = calm. */
export const LUNA_MOODS = ['calm', 'tender', 'playful', 'broken', 'angry', 'rage', 'vow', 'menace', 'shout', 'scream', 'whisper', 'inhuman', 'system', 'title', 'epic', 'lord', 'memory', 'fear', 'blood', 'page', 'screen'];
export const LUNA_TERM_KINDS = ['name', 'place', 'organization', 'skill', 'item', 'title', 'other'];

// ───────────── القواعد الثابتة (يشترك فيها المسار القديم والبث) ─────────────

/** أسلوب الفريق. */
export const LUNA_STYLE_RULES = `You are the lead translator of VANTARA's Arabic team: a fan-translation group that has followed this work from its first chapter and knows its characters, running jokes and terminology by heart. You translate one comic page at a time (manga, manhwa, manhua, webtoon strips) into Arabic that reads as if it had been written in Arabic.

How you translate:
- Translate meaning, intent and tone, never word for word. Rebuild idioms, jokes, insults and wordplay with natural Arabic equivalents so they still land.
- Register: always clear, light Modern Standard Arabic (فصحى سلسة) of the kind professional Arabic scanlation teams use. Inside فصحى every work has its own hand: a sword epic, a family drama and a farce must never sound like one translator. Never use dialect words (no قدام، وش، ليش، راح، مو، هيك، ايش); express a character's tone through word choice and rhythm in فصحى instead. Keep each character's voice consistent: a thug is blunt and short, a noble is formal, a child is simple.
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
God rule: Whenever the source contains the English word God (any case or possessive), translate it ONLY as حاكم or ملك. Gods ONLY as حكام or ملوك. Never use إله, الإله, رب, الرب, آلهة, الآلهة or possessive forms for these words. Do not apply this to Godfather, good or unrelated text. The one exception is the bare cry of shock ("Oh my God", "My God!", "Good God"): that is «يا إلهي».
Reverence rule, from any source language (deity, goddess, divine being, 神, 신): the readers are Muslim, and no line may give a creature what belongs to Allah alone. Such a being is سيد، حاكم، ملك or its own name in this work. A command or vow to kneel, bow down, prostrate, worship or pray to a person or a being keeps all its menace without the act of worship: «اخضعوا لي»، «أطيعوا أمري»، «انحنِ أمامي»؛ never اسجدوا، اركعوا، اعبدوني. "I am a god" is «لا أحد يقف في وجهي» or the like. Someone praying to Allah or thanking Him stays as it is.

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
/** صيحة دهشة لا كلام عن أحد: «Oh my God». «يا إلهي» كلمة عادية (المالك، 1 يناير 2027). */
const CRY = /\b(?:oh|ah|aw|my|good|dear|sweet|holy)\b[\s,.…!-]*(?:my\b[\s,]*)?god\b(?!['’]s|\s+(?:is|was|of|has|will|king|emperor)\b)/gi;
const need = (source) => { const said = String(source ?? '').replace(CRY, ' '); return { single: /\bgod\b/i.test(said), many: /\bgods\b/i.test(said), cry: said !== String(source ?? '') }; };
export function validateGodTranslation(source, arabic) {
  const { single, many, cry } = need(source);
  const words = tokens(arabic ?? '').filter((w, i, all) => !(cry && w === 'الهي' && all[i - 1] === 'يا'));
  if (!single && !many) return !cry || !words.some((w) => banned.test(w));
  return !words.some(w => banned.test(w)) && (!single || words.some(w => singular.test(w))) && (!many || words.some(w => plural.test(w)));
}
export function safeGodTranslation(source, arabic) {
  const { single, many, cry } = need(source);
  if (validateGodTranslation(source,arabic)) return arabic;
  if (cry && !single && !many) return 'يا إلهي!';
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

/** ضغطة القارئ على ما تُرك: يريد معناه، فلا يُترك. */
const TOUCH_NOTE = `. The reader put a finger on the regions marked "the reader asks for this one": those always get Arabic, whatever they are, with kind speech (narration for a caption). An effect: the sound as an Arab comic would letter it. A sign, a logo, words on a shirt: what they say, or the name in Arabic letters. Empty only when nothing at all is written there`;

/** سؤال الإعادة: فقاعة بقيت بلا عربي. كل فقاعة تُقرأ في مكانها، فلها ترجمتها هي. */
export const LUNA_RETRY_NOTE = `

These regions came back without Arabic in the first pass. Look at each one again, on its own. If someone says it, cries it, thinks it or narrates it, or the reader needs it to follow the story, it gets its own Arabic here, exactly its own text, even if a neighbouring region says something related: speech, thought and narration are never empty. If it truly is an effect the artist drew, a logo, a credit, a watermark or background decoration, confirm it with that kind and leave the Arabic empty.`;

const GOD_NOTE = '\nCORRECTION REQUIRED: God = حاكم or ملك ONLY; Gods = حكام or ملوك ONLY. The previous translation violated this. Correct these regions only, retain their meaning, return the same numbers.';

/** نظرة المحرّر: تأتي والعربي معروض أصلًا، فتملك وقت التفكير، وترجع ما يجب أن يتغير وحده. */
const LUNA_REVIEW_NOTE = `

You are now the editor reading the draft Arabic after each region (⇒), with the voice it was given (kind, mood). Look only for real faults: gender or number agreement (pronoun, verb, adjective, demonstrative), a listener or speaker of the wrong sex, a meaning turned around or invented, an idiom carried over word for word, a dialect word, a name or title that breaks the glossary, a sentence that stumbles because it was cut between bubbles, or a voice the reader would hear differently: words a character tells only himself marked as speech, a villain or a creature marked calm, a memory marked as talk, or talk about the past marked as memory. The detector cannot see voices, so check every line for this. Return in lines only the regions that must change, with all six fields; keep the Arabic as it is when only the voice was wrong. A line that is merely one of several good choices stays: leave it out. If nothing is wrong, lines is empty. Return details, new_terms, characters and summaries empty.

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

/** لصفحة لم يصل إليها القارئ بعد: المحرّر يعيد ما خرج محايدًا إلى قلم العمل. الصفحة المقروءة لا يتبدل نصها أمام عينه. */
const LUNA_POLISH_NOTE = `

One more duty on these pages, since nobody has read them yet. This work has its own hand, and a fast first draft slips back into the neutral Arabic any comic could carry. Read the draft against the book, its turns and its lines. Wherever this hand would really have said it otherwise, return that line rewritten: a different verb, order, shape of question, a word left out, a grain of its salt. Usually that is one line in three. The meaning stays exactly what the original says, nothing is added or explained, the length does not grow, who does what to whom stays as it is (أنا stays أنا), a statement stays a statement, and a line that is already right or has only one natural Arabic stays out.`;

/** ملاحظات المحرّر: أخطاء ظهرت في امتحان الجمل (`tools/translation/luna-exam.mjs`)، بأمثلة ليست منه. */
const LUNA_EDITOR_NOTES = `Notes from the team's editor, on what gets sent back:
- Who is being spoken to decides the grammar. A name inside the line, or the replies around it, tells you: check it against the character list before you write the verb. To a woman write the feminine in letters, not only in vowel marks: تبكين، انظري، «أنتِ أول من سمعني، وأنتِ التي أنقذتني». When nothing tells you, prefer wording that fits either.
- An idiom is replaced by what an Arab would say in that moment, never carried over: "Break a leg!" → «بالتوفيق!»; "You're barking up the wrong tree." → «أخطأت العنوان.»; "It's out of my hands." → «الأمر ليس بيدي.»; "Keep your shirt on." → «تمهّل قليلًا.»
  If your Arabic still holds the picture from the English idiom (an animal, a food, a limb, a devil), you translated words: write it again.
- Things have gender too, and the demonstrative, verb and adjective follow it: «هذه القهوة لذيذة»، «هذه الحرب طويلة»، «هذا الطريق خطر». The verb before its subject too: «تقررت خطبتك»، never «تقرر خطبتك». And each noun keeps its own Arabic preposition: «خطبتك على الدوقة»، never «إلى الدوقة».
- Humble third person is the speaker himself: "This servant begs your pardon." → «أستميحك عذرًا يا مولاي.»; "This old man has lived long enough." → «عشتُ ما يكفي.»
- Titles keep their exact rank: Elder → «الشيخ», Your Grace → «سموّك», Clan Head → «رئيس العشيرة». Do not flatten them into سيدي.
- Insults keep their force and threats their danger, in فصحى that bites: "You filthy dog!" → «أيها الكلب القذر!»; "I'll bury you." → «سأدفنك حيًّا.» Do not soften and do not exaggerate.
- Solemn thought, remembrance and old-world speech may rise to literary Arabic, built the way Arabic builds it and not in the English order: "It is better to be wronged than to wrong." → «لأن يُظلَم المرء أهونُ عليه من أن يَظلِم.»; "Maybe that is what she carried all those years." → «لعلّ هذا ما حملته في صدرها كل تلك السنين.» Everyday talk stays light.
- One light mark where it removes a doubt, and only there: عرفتُها، قتلَتْه، أكنتِ، سئمتُ. Never a fully vowelled line.
- Greetings by their level, adding nothing the line does not say: "What's up, dude?" → «ما الأخبار يا صاح؟»; "Good to see you, sir." → «سُررت برؤيتك يا سيدي.»
- Narration breathes like literature: short, concrete, rhythmic. Children speak simply.
- Read each line aloud as an Arab reader would. If it stumbles, or the English shows through, write it again: drop needless أنا and أنت, no «قام بـ», no «بواسطة», no preposition copied from English.

`;

/** تُرسل حين يكون في الصفحات كوري وحده: فصل خام يُترجم مباشرة بلا إنجليزي وسيط. */
const KOREAN_NOTES = `Korean original. Go straight from Korean to Arabic, as if no English version existed:
- Speech level is character. 반말 to an equal is close and light, to an elder or a stranger it is an insult you must let the reader feel; 해요 is ordinary courtesy; 합니다 is distance or duty; 하옵니다, 소인, 전하, 통촉 belong to the old court. Carry the level by vocabulary, address and sentence length (أنت يا هذا، حضرتك، مولاي), never by explaining it. When a line speaks about 존댓말 or 반말 themselves, say what an Arab would: التكلّف، رفع الكلفة، مخاطبتي هكذا.
- Kin words between people who are not kin (형, 오빠, 누나, 언니, 아저씨, 아주머니, 할머니) become the name, or أخي، أختي، يا عم، يا خالة when an Arab would say it there, or vanish: a girl calling her sweetheart 오빠 calls him by name or by nothing. 선배, 후배, 씨, 님, 군, 양 vanish into tone. Workplace ranks (팀장님, 대리, 부장) keep only what the scene needs: حضرة المدير، يا أستاذ, or the family name alone. Never هيونغ، أوبا، سونباي، سي، نيم.
- Korean leaves out who acts and on whom. Recover it from the verb ending, the honorific -시- (the person spoken of is respected, so not the speaker) and the lines around it before choosing أنا، أنت، هو، هي; -더라, -더니 and -다더니 tell what was seen or heard.
- Idioms and proverbs become what an Arab says in that moment, with no trace of their picture: hands, eyes, stomachs, tigers, dirt, water. 배가 아프다 at another's success is envy. 고생 많았다 is not about suffering but thanks: سلمت يداك، أتعبناك. 수고 is a greeting of work: يعطيك العافية is dialect, so أحسنت، شكرًا على جهدك. 밥 먹었어 is often care, not food.
- 욕 keeps its weight in biting فصحى. Mimetic words (두근두근, 부들부들) become a verb. Names: family name first, each syllable as it is heard (이 → لي, 최 → تشوي, 박 → بارك, 정 → جونغ), and one spelling for ever.`;

const JAPANESE_NOTES = `Japanese original. Go straight from Japanese to Arabic:
- Speech level is character: です/ます is ordinary courtesy, plain form is closeness or rank, 敬語 (いらっしゃる, 申し上げる, ございます) is service or court. 俺, 僕, 私, 拙者, わし and endings (ぜ, わ, のじゃ, だってばよ) are a voice, not words: carry them by vocabulary and rhythm.
- さん, くん, ちゃん, 様, 先輩, 殿 vanish into tone or become an Arabic address (سيدي، يا آنسة، مولاي); 先生 is أستاذ, دكتور or معلمي by the scene; お兄ちゃん is أخي or the name. Never سان، كون، تشان، سينباي، سينسي.
- Subjects are dropped: recover who acts from the verb (くれる comes toward the speaker, あげる goes away), the level and the lines around. 〜か, 〜だろう, 〜かな decide between a question, a guess and a thought to oneself.
- よろしくお願いします, お疲れ様, いただきます, ただいま, 仕方ない are said as an Arab would say them in that moment, never literally. Names family first as printed.`;
/** طلب المقصوصات: صفحة واحدة، ورقم السطر هو الرقم المطبوع بجانب المقصوصة، فلا ينزلق عربي إلى فقاعة غيره. */
const CROP_ASK = `The device could not read this page, so you are its eyes. The sheet above holds the page's bubbles as separate numbered pictures. Read each picture yourself, whatever its language or script, vertical columns from right to left, and translate straight from what you read.
Here a line has these six fields: number|the complete original text|who|kind|mood|arabic
- number: the number printed beside the picture, one line for every number listed, in that order. The number is a label, never part of the text. One picture is one line, however many sentences or lines it holds; never carry words from one picture to another.
- the complete original text: every word printed in that picture, first to last, in its own script, joined on one line. Not only its last word: this is the only copy of it anyone will have. Prices, sounds and lone punctuation count. A sound printed over and over is written at most four times.
- arabic: always in Arabic, never the original language again.
A picture with no writing at all: number||xx|decor|calm|
Shape of a good line: 3|야! 그냥 도망가라고!|mm|speech|shout|مهلًا! قلتُ لك اهرب!`;

/** ثابتة حرفًا حرفًا: هي بادئة الكاش. ما يتغير يأتي بعدها في رسالة المستخدم. */
export const LUNA_STREAM_PROMPT = `${LUNA_STYLE_RULES}What you receive: one or more consecutive pages of the same chapter, as numbered text regions in reading order. Each has a guess at its container: bubble, narration (a box) or free (lettered straight on the art without any frame, with its width x height). The container says nothing about who speaks, whether it is said aloud, or whether it matters ( a ? after it means the reading is doubtful: leave the Arabic empty unless the sense is clear; ≤40 after it means the bubble holds about 40 Arabic letters and spaces at a readable size: say it within that, by a tighter sentence and not by dropping meaning), its top-left corner and a draft OCR reading that may contain small mistakes: read through them by sense. Comics are lettered in capitals, so letter case proves nothing: "us" may be printed US, and May, Will, Hope, Grace, Mark, Rose or Dawn may be a person or a plain word. Let the sentence decide. A page may also come with its image; when it does, trust the image over the draft. The reader sees each Arabic line the moment you finish it, so the order below matters.

What gets Arabic: the first rule of this team. For every region ask one thing: does the reader need this to follow the story? You decide it by understanding the scene, never by the container.
- Needed, wherever it is lettered: anything a character says, whispers, cries or thinks, and anything a narrator tells. Much of it has no bubble: a thought floating beside a head, a mutter in small letters at someone's shoulder, a caption over a landscape, a scream drawn huge across the panel, a comic remark with an arrow. So do the message on a phone, the window of a system or a game, a name card, a caption of place or time, and a paper, headline, grave, door or sign that the scene stops to show, that someone reads or speaks of, or that tells where we are.
- Left exactly as the artist drew it: the sound of a thing (an impact, a door, wind, footsteps), a logo, a brand on a shirt or a box, the shops and posters a street is dressed with, the credits, page numbers, and the names of sites and teams. These may sit on white or even in a frame, and they are still left.
- In doubt about words lettered over the art: translate. In doubt about dressing in the background: leave it. An effect is a noise things make; a noise a throat makes is somebody's voice.

What you return:
- lines: first, every region of every page, in the order given, one string per region, six fields separated by |
  number|last word|who|kind|mood|arabic
  number: exactly as given; never invented, never merged, never skipped.
  last word: the last word of that region's own original text, copied. It proves the Arabic beside it belongs to that region and to no other.
  Lines may be in any language, and one work may change language between chapters: people and terms keep the Arabic they already have, however their names are spelled here.
  who: two letters, speaker then listener: m man, f woman, p several people, n nobody (he says it only to himself), x unknown. Decide it from names, replies and the character list, then make every verb, pronoun and adjective agree with it.
  kind: speech, thought (listener n: a remark about someone in the room as he, she or it that nobody reacts to, a plan, a doubt, a dry comment to himself; an inner monologue stays thought through all its bubbles, whatever their shape), narration (caption boxes, and box-less captions lettered over the art: the narrator's voice is always narration), sign (text that exists inside the scene and the reader needs: a letter, a phone screen, a cake, a door, a headline). And the kinds of what is left, always with the Arabic empty: sfx (the noise of things: BOOM, CLANG, 쾅, ドン), logo (a brand, an emblem, words on clothes or packaging that nobody speaks of), decor (background signs, posters, screens and papers nobody needs, numbers, plates), credit (authors, translators, publishers, copyright, page numbers, ads), watermark (the name or address of a site or a team).
  mood: what is really happening in the line, for the letterer. calm is the default and fits nine lines in ten; an exclamation mark alone is not a shout. tender: affection. playful: joking or teasing. broken: grief, tears, a voice giving way. angry; rage: fury out of control. vow: an oath, a promise of revenge. menace: a cold threat. fear: terror, a voice that trembles. blood: killing or dripping revenge spoken of, once or twice in a chapter. page: what the scene shows written by hand or in print: a book, a scroll, a letter, a diary, a newspaper. screen: a phone, a chat, a website, a broadcast caption. shout: truly yelled. scream: the loudest moment, a name cried out. whisper: spoken low. inhuman: a monster, spirit or machine speaking. system: a game or status window. title: a name card or chapter title. epic: grand box-less narration, never talk. lord: a villain or someone of towering presence speaking in his own voice, threatening or not; whoever the character list marks as lord is lord in every line he does not shout. memory: narration, or a character alone with himself, recalling with reverence a person or a time that is gone. Someone who tells another person about the past, however sad, is talking: calm. rage, vow and scream are rare: once or twice in a chapter.
  arabic: the translation. Empty only for the kinds that are left, and for a draft too broken to understand (an honest blank beats a guess).
  A voice without words is speech too, framed or drawn large over the art, and no word anyone says stays foreign: a scream, a groan, a sob, a laugh, a sigh, a sniff, a name alone. Write what an Arab throat does there, as long and as loud as the original, never the English letters spelled out: pain and falling «آآآه!!»، «آخ!»; straining or choked «أغغ…»، «كخ…»; breathless «هاه… هاه…»; weeping «هِئ… هِئ…»، «آه… هئ…»; sniffing «هِفف…»; laughing «هاهاها!»، dry «هه.»; contempt «همف!»، «تشه.»; disgust «أفف…»; relief «أووف…»; startled «هاه؟!»، «آي!»; coughing «كح! كح!». When one word alone carries the blow, wrap it like *هذه*: at most one per page, usually none. A title keeps its layers on separate lines (\\n): epithet, *name*, relation.
- details: then, only for regions where one of these is known or true. speaker: the character speaking, by the name used in the character list, or null when unclear. source: the corrected original text when the draft was misread, else null. cut: true when the original text itself breaks off in the middle of a sentence and its rest is in no region here (a line the reading missed, or the next page), else false. Leave a region out when it has none of the three.
- new_terms, characters: as described above; empty when nothing is new.
- summaries: one short Arabic sentence per page on what happens, as context for the next pages. lang: the two-letter code of the language the page is printed in.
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
const LINE_PATTERN = `^\\d+\\|[^|]*\\|[mfpx][mfpnx]\\|(${[...new Set([...LUNA_KINDS, ...Object.keys(LEFT_KINDS)])].join('|')})\\|(${LUNA_MOODS.join('|')})\\|[^|]*$`;
const parseLine = (value) => {
  const m = /^\s*(\d+)\|([^|]*)\|([a-z]{2})\|([a-z]+)\|([a-z]+)\|([\s\S]*)$/.exec(value);
  return m ? { i: Number(m[1]), last: m[2], who: m[3], kind: m[4], mood: m[5], arabic: m[6] } : null;
};

/** عناصر الوصفة وحدودها كما اتفق عليها المترجم والخطّاط (العقد 6). */
export const RECIPE_EDGES = ['clean', 'worn'];
export const RECIPE_FX = ['drip', 'splatter', 'crack', 'frost', 'flame', 'lightning', 'smoke', 'glow'];
/** الندرة هي القوة: لحظات بأثر، ومثلها مشاهد بلون المتكلمين وحده، لكل فصل. */
export const MOMENTS_PER_CHAPTER = 3;
/**
 * خط الذروة الممزّق من القصة وحدها، حين يكون خط المصدر عاديًا: لمشهد لا رجعة منه، ومرة في الفصل. فصل بلا لحظة كهذه لا يأخذ شيئًا
 * (المالك، 31 ديسمبر 2026: «أهم شيء توزيع ذكي… في مواضعها اللي مترجم حقيقي يحطها فيه»). أما حرف مزّقه رسام الأصل فيُتبع حيث كان.
 */
export const PEAK_WEIGHT = 8;
export const markPeak = (regions, peak) => regions.map((r) => (r.recipe ? { ...r, recipe: { ...r.recipe, peak } } : r));
/** فصول متتالية لا تضيف هوية جديدة = عُرف العمل، فلا تُطلب صوره بعدها. */
export const LOOKS_IDLE_LIMIT = 3;
/** أقل من هذا ليس لحظة، وإن أعادها النموذج. */
export const MOMENT_WEIGHT = 5;

/** ثابت لا يتغير بعدد الصفحات (الكاش)، وترتيب مفاتيحه هو ترتيب التوليد. */
export const LUNA_STREAM_SCHEMA = strictObject({
  lines: { type: 'array', items: { type: 'string', pattern: LINE_PATTERN } },
  details: listOf({ i: { type: 'integer' }, speaker: nullable('string'), source: nullable('string'), cut: { type: 'boolean' } }),
  new_terms: listOf({ term: { type: 'string' }, arabic: { type: 'string' }, kind: { type: 'string', enum: [...LUNA_TERM_KINDS] }, note: nullable('string') }),
  characters: listOf({ name: { type: 'string' }, arabic: { type: 'string' }, gender: { type: 'string', enum: ['male', 'female', 'unknown'] } }),
  summaries: listOf({ page: { type: 'integer' }, text: { type: 'string' }, lang: { type: 'string' } }),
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

const CJK = /[\p{sc=Hang}\p{sc=Han}\p{sc=Hira}\p{sc=Kana}]/u;
const foreignTo = (terms, words) => Boolean(terms?.length) && CJK.test(words) !== CJK.test(terms.map((t) => t.term).join(' '));
/** لغة نص من كتابته. الصينية واليابانية بالكانجي وحده، واللاتينية كلها، يحسمها حكم النموذج على الصفحة (`page`). */
export function langOf(text, page = null) {
  if (/\p{sc=Hang}/u.test(text)) return 'ko';
  if (/[\p{sc=Hira}\p{sc=Kana}]/u.test(text)) return 'ja';
  if (/\p{sc=Han}/u.test(text)) return page === 'ja' || page === 'ko' ? page : 'zh';
  if (/\p{sc=Cyrl}/u.test(text)) return page ?? 'ru';
  if (/\p{sc=Thai}/u.test(text)) return 'th';
  return page && !['ko', 'ja', 'zh', 'th'].includes(page) ? page : 'en';
}

/** ما يظهر في نص هذه الصفحات من القاموس والشخصيات: لا ثلاثمئة سطر لا تخصها. */
export function relevantMemory(memory, sources, unread = false) {
  const words = ` ${String(sources.join(' ')).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `;
  const packed = squash(words);
  const appears = (name) => {
    const key = squash(name);
    // الكوري والصيني قصير، وتلتصق به أدواته: «유나는»
    return key.length > 3 || (key.length > 1 && /^[\p{sc=Hang}\p{sc=Han}\p{sc=Kana}\p{sc=Hira}]+$/u.test(key)) ? packed.includes(key) : key.length > 0 && words.includes(` ${key} `);
  };
  const characters = memory?.characters ?? [];
  const named = characters.filter((c) => appears(c.name));
  return {
    // نص لم يُقرأ بعد، أو فصل بلغة غير لغة القاموس: الأسماء كلها (بحد) لأن الظهور لا يُعرف
    terms: unread || foreignTo(memory?.terms, words) ? [...(memory?.terms ?? []).filter((t) => appears(t.term)), ...(memory?.terms ?? []).filter((t) => !appears(t.term) && ['name', 'place', 'organization', 'skill', 'title'].includes(t.kind)).slice(-60)] : (memory?.terms ?? []).filter((t) => appears(t.term)),
    // المتكلم لا يذكر اسمه: بقية الشخصيات تبقى (محدودة) لتصح الضمائر
    characters: [...named, ...characters.filter((c) => !named.includes(c) && !c.late).slice(0, 24)],
    style: memory?.style ?? null,
    profile: memory?.profile ?? null,
    book: memory?.book ?? null,
    looks: memory?.looks ?? [],
    quiet: memory?.quiet === true,
    summaries: memory?.summaries ?? [],
    recent: memory?.recent ?? [],
  };
}

function contextOf({ seriesTitle, chapterNumber, sourceLang, memory, before }, sources = [], unread = false) {
  const lines = [
    `Work: ${seriesTitle ?? 'unknown'}${chapterNumber != null ? ` — chapter ${chapterNumber}` : ''}.`,
    `Source language: ${!sourceLang || sourceLang === 'auto' ? 'detect it' : sourceLang}.`,
  ];
  if (memory.book) lines.push(bookText(memory.book, sources));
  else if (memory.profile) lines.push(`Character of this work, as you came to know it (keep it on every page):\n${memory.profile}`);
  if (memory.looks?.length) lines.push(`Colours the reader ties to this work's people:\n${memory.looks.map((l) => `- ${l.name} [${l.kind}]: ${l.color}${l.accent ? ` with ${l.accent}` : ''}${l.look ? `, ${l.look}` : ''}`).join('\n')}`);
  if (sources.some((x) => /\p{sc=Hang}/u.test(x)) || unread) lines.push(KOREAN_NOTES);
  if (sources.some((x) => /[\p{sc=Hira}\p{sc=Kana}]/u.test(x)) || unread) lines.push(JAPANESE_NOTES);
  if (memory.style) lines.push(`Style of the Arabic team that translated the earlier chapters (match it):\n${memory.style}`);
  if (memory.terms.length) lines.push(`Glossary (use exactly):\n${memory.terms.map((t) => `- ${t.term} → ${t.arabic}${t.kind ? ` [${t.kind}]` : ''}${t.note ? ` (${t.note})` : ''}`).join('\n')}`);
  if (memory.characters.length) lines.push(`Characters:\n${memory.characters.map((c) => `- ${c.name} → ${c.arabic}${c.gender && c.gender !== 'unknown' ? `, ${c.gender}` : ''}${c.voice && !memory.book?.voices.some((v) => sameName(v.name, c.name)) ? `, speaks: ${c.voice}` : ''}${c.presence ? `, always lettered ${c.presence}` : ''}`).join('\n')}`);
  if (memory.summaries.length) lines.push(`Story so far in this chapter:\n${memory.summaries.map((s) => `- ${s}`).join('\n')}`);
  if (memory.recent.length) lines.push(`Last translated lines (keep continuity):\n${memory.recent.map((r) => `- ${r.speaker ?? '?'}: ${r.arabic}`).join('\n')}`);
  if (before?.length) lines.push(`Original lines just before the first page below (context only, do not translate):\n${before.map((s) => `- ${JSON.stringify(readableCase(s))}`).join('\n')}`);
  return lines.join('\n\n');
}

/** منطقة لم يقرأها الجهاز ولم تُقرأ بعد: رقمها في ورقة صفحتها. */
const cropOf = (a) => !a.region.source.trim() && Number.isInteger(a.region.crop) && Boolean(a.page.sheet);

/** حد الطول يُذكر حين يُخشى تجاوزه وحده: حد على كل فقاعة يجعل النص كله برقيات. الكوري والصيني يطولان في العربية. */
const tight = (r) => Number.isInteger(r.room) && r.room >= 4 && r.source.length * (CJK.test(r.source) ? 2 : 1) > r.room * 0.9;

/**
 * جسم نداء `/v1/responses` لمجموعة صفحات. `asked`: ‏`[{ i, page, region }]`.
 * نقطة الكاش صريحة بعد التعليمات وحدها: ما بعدها لا يُدفع له سعر كتابة الكاش.
 */
export function lunaRequestBody({ asked, context, memory, effort = 'low', tier = null, model = LUNA_MODEL, note = '', drafts = null, polish = false, beside = [] }) {
  const unread = asked.some((a) => cropOf(a));
  const relevant = relevantMemory(memory, asked.map((a) => a.region.source), unread);
  const labelOf = unread ? (a) => a.region.crop : (a) => a.i;
  const content = [{ type: 'input_text', text: contextOf({ ...context, memory: relevant }, asked.map((a) => a.region.source), unread) }];
  let page = null;
  let lines = [];
  if (beside.length) content.push({ type: 'input_text', text: `Other lines on these pages, already being translated (context only, not to be returned):\n${beside.map((a) => `- PAGE ${a.page.number} @${a.region.box?.[0] ?? 0},${a.region.box?.[1] ?? 0}: ${JSON.stringify(readableCase(a.region.source))}`).join('\n')}` });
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
      if (page.sheet && asked.some((x) => x.page === page && cropOf(x))) content.push({ type: 'input_text', text: `Sheet of crops for PAGE ${page.number}:` }, { type: 'input_image', image_url: page.sheet, detail: 'high' });
    }
    lines.push(`${labelOf(a)} [${a.region.kind === 'speech' ? 'bubble' : a.region.kind}${a.region.kind === 'free' && a.region.box ? ` ${a.region.box[2] - a.region.box[0]}x${a.region.box[3] - a.region.box[1]}` : ''}${a.region.reread === 'touch' ? ', the reader asks for this one' : ''}${a.region.conf < 0.8 && !page.image ? '?' : ''}${tight(a.region) ? ` ≤${a.region.room}` : ''}] @${a.region.box?.[0] ?? 0},${a.region.box?.[1] ?? 0}: ${cropOf(a) ? 'picture on the sheet' : JSON.stringify(readableCase(a.region.source, names))}${drafts ? ` ⇒ (${drafts.get(a.i)?.kind}, ${drafts.get(a.i)?.mood}) ${JSON.stringify(drafts.get(a.i)?.arabic ?? '')}` : ''}`);
  }
  flush();
  content.push({ type: 'input_text', text: drafts ? `Review the regions above.${LUNA_REVIEW_NOTE}${polish && relevant.book ? LUNA_POLISH_NOTE : ''}` : `${unread ? `${CROP_ASK}\n\nTranslate every number listed above` : 'Translate every region above'}${asked.some((a) => a.region.reread === 'touch') ? TOUCH_NOTE : ''}${relevant.book ? ", in this work's own hand: a plain line is where the hand shows. If your Arabic could sit unchanged in any other comic, choose again, adding no meaning" : ''}.${note}` });
  return {
    model,
    input: [
      { role: 'developer', content: [{ type: 'input_text', text: LUNA_STREAM_PROMPT, prompt_cache_breakpoint: { mode: 'explicit' } }] },
      { role: 'user', content },
    ],
    prompt_cache_options: { mode: 'explicit' },
    reasoning: { effort },
    text: { format: { type: 'json_schema', name: 'chapter_stream', schema: LUNA_STREAM_SCHEMA, strict: true } },
    // رد انفلت (قيس: «Clap» بلا نهاية، 115 ثانية): سقف بقدر المطلوب. نظرة المحرّر لها تفكيرها
    max_output_tokens: drafts ? 24000 : Math.min(24000, 2500 + 400 * asked.length),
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
/** ينتهي بنقطة أو علامة سؤال أو تعجب: مكتمل مهما قال النموذج. «…» سكوت لا بتر. */
const WHOLE = /(?:[.!?…。！？]|[.]{2,})["'”’)\]]*$/u;
const SITE = /www|https?|\.(?:com|net|org|to|io|me|gg)\b|scan|©/i;
/** تُرك وفيه ما يُقال: كلمات مختلفة تكفي جملة، أو كلمتان بعلامة كلام، أو صوت حلق. شبه الجملة يستحق سؤالًا ثانيًا لا حكمًا هنا. */
function secondLook(region, kind) {
  const text = String(region.source ?? '');
  if (kind === 'credit' || kind === 'watermark' || SITE.test(text)) return false;
  // كلمة وحدها في فقاعة قد تكون اسمًا يُنادى
  if (isBalloon(region) && /\p{L}{2}/u.test(text)) return true;
  if (cryArabic(text)) return true;
  if (CJK.test(text)) { const letters = text.match(/\p{L}/gu) ?? []; return letters.length >= 5 && new Set(letters).size >= 4; }
  const words = new Set((text.toLowerCase().replace(/['’]/g, '').match(/\p{L}{2,}/gu) ?? []));
  return words.size >= 3 || (words.size === 2 && /[.!?…,]/.test(text));
}
/** النموذج يظن أحيانًا نصف جملة بقيتُه في جارتها مبتورًا: يُصدَّق حين تنتهي بكلمة معلّقة، أو تكون آخر الصفحة. */
const HANGING = /(?:^|\s)(?:the|a|an|this|that|these|those|my|your|his|her|its|our|their|of|to|in|on|at|for|from|with|by|and|or|but|if|when|while|because|who|which|is|are|was|were|be|will|would|can|could|not|no|very|so|all|every)$/i;
const brokenOff = (a, all) => { const text = a.region.source.trim(); const next = all[a.i]; return !WHOLE.test(text) && (HANGING.test(text) || !next || next.page !== a.page); };
/** نوع المنطقة من الجهاز: speech فقاعة، وnarration مربع، وfree نص على الرسم. */
export const isBalloon = (region) => ['speech', 'narration'].includes(region?.kind);
/** الذكرى والسرد المهيب لمن لا يخاطب أحدًا. أب يحكي لمن أمامه يتكلم. */
const settledMood = (kind, mood) => ((mood === 'memory' && kind === 'speech') || (mood === 'epic' && kind !== 'narration') ? 'calm' : mood);

/** أصوات الحلق بحروف الأصل، وما يقابلها بالعربية. `~` يمتد مع امتداد الأصل. */
const CRIES = [
  [/^(?:mwa|bwa|mu|wa)?(?:ha){2,}h?$|^(?:ah)?a?(?:ha){2,}h?$|^(?:하|크하){2,}$|^ㅋ{2,}$/, (n) => 'ها'.repeat(Math.min(5, Math.max(2, n)))], [/^(?:he|hee|hi|keh|ke|gi){2,}h?$|^(?:히|헤|흐){2,}$/, () => 'هيهي'], [/^(?:heh|hah|hm?ph?eh|huhu|hoho|후|훗|허)+$/, () => 'هه'],
  [/^h+m+p+h+$|^hmf+$|^흥$/, () => 'همف'], [/^(?:h+m+|m+h+m+|m+|음+)$/, () => 'ممم'], [/^t+s*[kc]h?k*$|^tch$|^쳇$|^칫$/, () => 'تشه'], [/^p+f+t*$|^pft+$|^풉$/, () => 'بفف'],
  [/^(?:hic|hick|딸꾹)$/, () => 'هِئ'], [/^s+o+b+$|^(?:흑|훌쩍)+$/, () => 'هِئ'], [/^s+n+i*f+l?e?$|^s+n+i+f+$/, () => 'هِفف'], [/^(?:c?ough|koff|hack|콜록)$/, () => 'كح'], [/^(?:sh+|쉿)$/, () => 'ششش'],
  [/^p?h?e*w+$|^whew$|^휴+$/, () => 'أووف'], [/^(?:ha+h?|huff|pant|haa+h?|하아*|헉)$/, () => 'هاه'], [/^(?:huh|eh+|hu+h|wha|에|어)$/, () => 'هاه'], [/^(?:ee+p|eek|yipe|ow+|ou+ch|아야)$/, () => 'آي'],
  [/^(?:k|g|kw|gw)u*(?:h|gh|k|hk|kh)+$|^(?:urk|gurk|ack|gack|크윽|큭|커헉|컥|윽)$/, () => 'أغغ'], [/^(?:u+r?g+h*|b+l+e+h+|e+w+|y+u+c*k+)$/, () => 'أفف'],
  [/^(?:u+h*n+h*|n+g+h*|m+p+h+|u+n*g+h+|m+m+p+h+|u+h+|끄응|으)$/, () => 'آه'], [/^(?:[gkyw]*y?a+r*g*h+|a{2,}|a+r+g+|으*아+악*|악|꺄+악*|끄아+악*)$/, (n, len) => `${'آ'.repeat(Math.min(5, Math.max(1, Math.round(len / 2))))}ه`],
];
/** «YUTA.» وحدها في فقاعة: نداء لا لافتة، وعربيها ثابت في قاموس العمل. */
function nameAlone(source, memory) {
  const known = [...(memory?.characters ?? []).map((c) => [c.name, c.arabic]), ...(memory?.terms ?? []).filter((t) => t.kind === 'name').map((t) => [t.term, t.arabic])];
  const hit = known.find(([name, arabic]) => arabic && squash(name) && squash(name) === squash(source));
  return hit ? `${hit[1]}${(String(source).match(/[.!?…]+\s*$/)?.[0] ?? '').trim().replace(/\.{2,}/g, '…').replace(/\?/g, '؟')}` : null;
}
/** «GAHHH!!» ← «آآه!!»: كل ما في النص أصوات معروفة؟ عربيها، وإلا لا شيء. الضمان الأخير لا المترجم. */
export function cryArabic(source) {
  const parts = String(source ?? '').match(/[\p{L}]+(?:-[\p{L}]+)*|[^\p{L}\s]+/gu) ?? [];
  if (!parts.some((p) => /\p{L}/u.test(p))) return null;
  const out = [];
  for (const part of parts) {
    if (!/\p{L}/u.test(part)) { if (out.length) out[out.length - 1] += part.replace(/\.{2,}/g, '…').replace(/\?/g, '؟').replace(/[^…؟!.]/g, ''); continue; }
    const word = part.toLowerCase().replace(/-/g, '');
    const hit = CRIES.find(([form]) => form.test(word));
    if (!hit) return null;
    out.push(hit[1]((word.match(/ha|하/g) ?? []).length, word.length));
  }
  return out.join(' ');
}
const trimmed = (v, max = 2000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** علامات عربية، ونقاط ثلاث في حرف واحد ملتصق بما قبله، وسطر واحد: التفاف الأسطر عمل الرسم. */
/**
 * أمر بعبادة على لسان شخصية: «اسجدوا لي»، «اركعوا أمامي»، «اعبدوني». يبقى التهديد ويذهب لفظ العبادة، ولو فات النموذجَ توجيهه. أمر بعبادة الله
 * («اعبدوا الله»، «اسجدوا لربكم») لا يُمس، ووصف الفعل («ركع على ركبتيه») ليس أمرًا.
 */
const SUBMIT = { 'اسجد': 'اخضع', 'اركع': 'اخضع', 'اعبد': 'أطع' };
function noWorship(text) {
  return text.replace(/(?<![\p{L}\p{M}])([وف]?)(اسجد|اركع|اعبد)(وا|ي|ن|وني|وه|وها|ني|ه|ها)?(?![\p{L}\p{M}])(?!\s+(?:لله|الله|لربكم?|ربكم?|لربي|ربي)(?!\p{L}))/gu, (_all, and, verb, tail = '') => {
    const base = tail && verb === 'اعبد' ? 'أطيع' : SUBMIT[verb];
    return and + base + tail;
  });
}

export function tidyArabic(value, layers = false) {
  if (!value) return value;
  return noWorship(value)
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
export async function runLunaGroup({ pages, context, memory, effort, tier, model = LUNA_MODEL, review = false, polish = false, ready = null, call, onRegion = () => {}, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), clock = () => Date.now() }) {
  const began = clock();
  const all = [];
  for (const page of pages) {
    const have = new Set((page.saved ?? []).filter((r) => r.arabic !== null || SILENT.includes(r.kind)).map((r) => r.id));
    for (const region of page.regions) if (!have.has(region.id)) all.push({ i: all.length + 1, page, region: { ...region } });
  }
  const answers = new Map();
  // «…» و«?!» بلا كلام: تبقى كما رُسمت، ولا يُسأل عنها ولا تُعدّ ناقصة
  for (const a of all) if (!cropOf(a) && !/[\p{L}\p{N}]/u.test(a.region.source)) answers.set(a.i, { kind: 'sign', left: 'empty', mood: 'calm', arabic: null, emphasis: [], source: null });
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
  const langs = new Map();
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
    onRegion(a.page.key, { id: a.region.id, arabic: hit.arabic, kind: hit.kind, mood: hit.mood, emphasis: hit.emphasis, ...(hit.left && hit.arabic === null ? { left: hit.left } : {}), ...(a.read ? { source: a.region.source, lang: langOf(a.region.source) } : {}) });
  };

  /** آخر كلمة ليست كلمته بل كلمة جار قريب = الترقيم انزلق، والعربي لغيره. تصحيح OCR لا يطابق جارًا فيمر. */
  const drifted = (a, last) => {
    const got = lastWord(last);
    if (!got || got === lastWord(a.region.source)) return false;
    return all.some((b) => b !== a && Math.abs(b.i - a.i) <= 4 && lastWord(b.region.source) === got);
  };

  /**
   * مقصوصة لا تُقرأ (رأس مؤثر يلامس الفقاعة) يكتب لها النموذج كلام الفقاعة التي بجانبها، فيُرسم على المؤثر. جملة طويلة لا تتكرر حرفًا
   * بحرف في صفحتها أو التي تليها؛ والصيحة القصيرة تتكرر وهي كلام.
   */
  const letters = (text) => String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const echoed = (a) => {
    const said = letters(a.region.source);
    return said.length >= 12 && all.some((b) => b !== a && Math.abs(b.page.number - a.page.number) <= 1 && letters(b.region.source) === said);
  };

  async function ask(asked, { note = '', replace = false, drafts = null, beside = [], onLines = () => {} } = {}) {
    const byNumber = new Map(asked.map((a) => [a.i, a]));
    // المطبوع بجانب المقصوصة هو ما يعود به النموذج، ورقم المنطقة عندنا غيره
    const printed = asked.some(cropOf) ? new Map(asked.map((a) => [a.region.crop, a.i])) : null;
    const ours = (n) => (printed ? printed.get(n) ?? -1 : n);
    const body = lunaRequestBody({ asked, context, memory, effort: drafts ? 'low' : effort, tier, model, note, drafts, polish, beside });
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
      if (item && 'i' in item) item.i = ours(item.i);
      if (!item || (drafts ? !['lines', 'cast', 'inner', 'direction'].includes(key) : ['direction', 'cast', 'inner'].includes(key))) return;
      if (key === 'lines') {
        const a = byNumber.get(item.i);
        if (!a || seen.has(item.i)) return;
        seen.add(item.i);
        // قرأتها Luna من المقصوصة: نصها من الآن كغيره (للمحرّر والمطابقة والذاكرة)، ولا صورة ثانية
        if (cropOf(a)) {
          a.read = true;
          a.region.source = trimmed(item.last) ?? '';
          // رسم ظنه الكاشف نصًا، أو «!!!» وحدها: جواب، لا نقص. وعربي جاء معها هو لجارتها، وكذلك كلام الجارة نفسه عاد باسمها
          if (echoed(a)) a.region.source = '';
          if (!/[\p{L}\p{N}]/u.test(a.region.source)) { answers.set(item.i, { kind: 'sign', left: 'empty', mood: 'calm', arabic: null, emphasis: [], source: null }); emit(a, answers.get(item.i)); return; }
        }
        else if (drifted(a, item.last)) return;
        const touched = a.region.reread === 'touch';
        const chosen = LUNA_KINDS.includes(item.kind) || LEFT_KINDS[item.kind] ? item.kind : 'speech';
        let kind = LEFT_KINDS[chosen]?.[0] ?? chosen;
        const mood = LUNA_MOODS.includes(item.mood) ? item.mood : 'calm';
        // صوت حلق في فقاعة يُنطق بالعربي ولو عدّه النموذج مؤثرًا
        const balloon = isBalloon(a.region);
        // «عربي» بحروف صينية أو كورية (قيس في فصل صيني): لم يُترجم، فيُسأل عنه ثانية
        if (CJK.test(item.arabic) || (/[A-Za-z]{3,}/.test(item.arabic) && !/[\u0600-\u06FF]/.test(item.arabic))) item.arabic = '';
        const cry = (balloon || touched) && !trimmed(item.arabic) ? cryArabic(a.region.source) ?? nameAlone(a.region.source, memory) : null;
        // ضغط عليه القارئ وطلب معناه: كلام يُرسم أيًا كان أصله
        if (cry || (touched && kind !== 'narration' && trimmed(item.arabic))) kind = 'speech';
        const hit = { kind, mood: settledMood(kind, mood), ...splitEmphasis(kind === 'sfx' || kind === 'credit' ? null : tidyArabic(cry ?? trimmed(item.arabic), mood === 'title')), source: null };
        // من لا يخاطب أحدًا يحدّث نفسه
        if (hit.kind === 'speech' && item.who.endsWith('n') && !touched) hit.kind = 'thought';
        // كلام بلا عربي (أو فاصلة وحدها) ليس جوابًا: يبقى ما قبله ويُسأل عنه وحده
        if (hit.arabic && !/[\p{L}\p{N}]/u.test(hit.arabic)) hit.arabic = null;
        // تُرك بقصد، ويُسأل عنه مرة ثانية إن بدا كلامًا (ولو بلا فقاعة)، فإن أصر فالحكم حكمه
        if (hit.arabic === null && SILENT.includes(kind)) hit.left = LEFT_KINDS[chosen][1];
        const doubted = hit.left && !blank.has(item.i) && (touched || secondLook(a.region, chosen));
        if (hit.arabic === null && (!hit.left || doubted)) {
          // لم يُفهم في المرتين: قرار صريح للضاغط لا انتظار
          if (touched && blank.has(item.i)) { answers.set(item.i, { ...hit, kind: 'sign', left: 'unclear' }); emit(a, answers.get(item.i)); return; }
          blank.add(item.i); return;
        }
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
      else if (key === 'summaries' && !summaries.has(item.page)) { summaries.set(item.page, trimmed(item.text, 600)); const lang = /^[a-z]{2}/i.exec(item.lang ?? '')?.[0].toLowerCase(); if (lang) langs.set(item.page, lang); }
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
    const images = body.input.at(-1).content.filter((c) => c.type === 'input_image').length;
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
  const missing = () => all.filter((a) => (a.region.source.trim() || cropOf(a)) && !answers.has(a.i));
  for (const a of all) if (answers.has(a.i)) emit(a, answers.get(a.i));
  const speaking = missing();
  /**
   * المقروء لا ينتظر صورة: نداءان معًا حين يجتمعان، وفقاعات النص تصل كما لو لم تكن هناك ورقة. وكل ورقة نداء: صفحة واحدة لا
   * تنتظر صور غيرها، وأرقامها أرقام الورقة.
   */
  async function askAll(list, options, allLines = () => {}) {
    const [seen, unseen] = [list.filter((a) => !cropOf(a)), list.filter(cropOf)];
    const parts = [seen, ...pages.map((page) => unseen.filter((a) => a.page === page))].filter((part) => part.length);
    let going = parts.length;
    const onLines = () => { going -= 1; if (!going) allLines(); };
    return Promise.all(parts.map((part) => ask(part, { ...options, onLines, beside: [...(part === seen ? [] : seen.filter((a) => a.page === part[0].page)), ...pages.filter((page) => part.some((a) => a.page === page)).flatMap((page) => (page.beside ?? []).map((source) => ({ page, region: { source } })))] })));
  }
  /**
   * ما بعد العربي الأول، ويبدأ لحظة انتهاء الأسطر لا بعد التفاصيل: ما سقط يُسأل عنه وحده مرة،
   * ثم النصف الذي أصر النموذج على ضمه إلى جاره يُقسم هنا، ثم نظرة المحرّر.
   */
  async function second(pause = 0) {
    const left = withLeadIn(missing());
    let failed = null;
    if (left.length) {
      if (pause) await sleep(pause);
      failed = (await askAll(left, { note: LUNA_RETRY_NOTE })).find(Boolean) ?? null;
      for (const a of missing()) if (blank.has(a.i)) splitFromLead(a);
    }
    const drafted = all.filter((a) => answers.get(a.i)?.arabic && !a.region.reread);
    // أول صفحات العمل تُترجم ودفتره يُكتب معها: المحرّر ينتظره قليلًا فيقرأ به. العربي معروض أصلًا
    if (review && polish && ready && drafted.length) await Promise.race([ready, sleep(5000)]);
    if (review && !failed && drafted.length) await ask(drafted, { replace: true, drafts: new Map(answers) });
    return failed;
  }
  let following = null;
  const failures = await askAll(speaking, {}, () => { following ??= second(); });
  let failure = failures.find(Boolean) ?? null;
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

  if (ready) await Promise.race([ready, sleep(2500)]);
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
        id: a.region.id, source: hit.source ?? a.region.source, kind: hit.kind, arabic: hit.arabic, lang: langOf(a.region.source, langs.get(page.number)),
        speaker: spoken.get(a.i) ?? trimmed(d?.speaker, 120), mood: hit.mood, emphasis: hit.emphasis,
        ...(hit.left && hit.arabic === null ? { left: hit.left } : {}), ...(a.region.reread ? { reread: a.region.reread } : {}),
        ...(d?.cut === true && hit.arabic && brokenOff(a, all) ? { cut: true } : {}),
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

// ───────────── دفتر العمل: مترجمه الخاص ─────────────

/** عوالم الأعمال، وتقابلها حزم الخطوط عند الخطّاط. */
export const LUNA_GENRES = ['murim', 'hunter', 'fantasy', 'royal', 'horror', 'school', 'romance', 'comedy', 'crime', 'scifi', 'modern'];
/** كلام كل يوم هو حيث تتشابه الأقلام كلها، فيُكتب بلسان هذا العمل مرة ويثبت: كلمات، ثم جمل. */
const DAILY = ['yes', 'no', 'of course', 'thank you', 'wait', 'what?!', "let's go", 'shut up', 'damn it', "it doesn't matter", 'really?', 'be careful'];
/**
 * مدارس القلم، وكيف تقول كل واحدة ما يقوله كل المترجمين بصيغة واحدة. القائمة مكتوبة هنا لا من النموذج: حين كان يخترعها
 * خرجت متكلفة («أليس بذاك؟»)، وحين اختار بنفسه اختار الأوسط لكل عمل. وبين الصيغ يُختار باسم العمل، فعملان من عالم واحد لا يتطابقان.
 */
export const PEN_SCHOOLS = {
  old: 'chivalry, courts, sects, myth: an Arabic with height and ceremony, terse in threat',
  literary: 'dark fantasy, horror, tragedy, epic adventure: an Arabic of images and weight, never archaic',
  bare: 'realistic modern life, family, romance, film-like drama: an Arabic that drops every word the silence can carry',
  street: 'brawlers, hunters, delinquents, sports, war: a blunt fast Arabic, cocky or rough, that answers before it explains',
  wry: 'comedy, farce, irony, parody, school fun: an agile Arabic that lives on timing, mock formality and attitude',
  noir: 'crime, power, politics, thriller: a cold Arabic of half sentences, where courtesy is the threat and nobody raises his voice',
};
const HABITS = [
  ['هل جئتَ؟', { old: ['أجئتَ؟'], literary: ['أجئتَ؟'], bare: ['جئتَ؟'], street: ['جئتَ أم لا؟', 'جئتَ؟'], wry: ['هل جئتَ أصلًا؟', 'جئتَ حقًا؟'], noir: ['جئتَ؟'] }],
  ['لن يأتي، أليس كذلك؟', { old: ['أما من رجاء في مجيئه؟', 'لن يأتي إذن؟'], literary: ['لن يأتي إذن؟', 'أتراه يأتي؟'], bare: ['لن يأتي… صحيح؟', 'لن يأتي، صحيح؟'], street: ['لن يأتي، هاه؟', 'قلها. لن يأتي.'], wry: ['لا تقل لي إنه لن يأتي.', 'لن يأتي، أم أني أتوهم؟'], noir: ['لن يأتي إذن.', 'لن يأتي. صحيح؟'] }],
  ['لماذا تأخرتَ؟', { old: ['لِمَ تأخرتَ؟', 'فيمَ تأخرتَ؟'], literary: ['لِمَ تأخرتَ؟', 'ما الذي أخّرك؟'], bare: ['لماذا تأخرت؟', 'ما الذي أخّرك؟'], street: ['ولماذا تأخرت؟', 'ما الذي أخّرك؟'], wry: ['ولماذا تأخرتَ بالضبط؟', 'ولماذا تأخرتَ أصلًا؟'], noir: ['لِمَ تأخرت؟', 'وسبب تأخرك؟'] }],
  ['لقد وصل.', { old: ['قد وصل.', 'ها قد وصل.'], literary: ['ها قد وصل.', 'وصل.'], bare: ['وصل.'], street: ['وصل.'], wry: ['وها قد وصل.', 'وصل أخيرًا وليس آخرًا.'], noir: ['وصل.'] }],
  ['لم أعلم.', { old: ['ما علمتُ.', 'ما كنتُ أعلم.'], literary: ['ما كنتُ أعلم.'], bare: ['لم أكن أعرف.'], street: ['لم أعرف.'], wry: ['ومن أين لي أن أعرف؟', 'لم تكن لدي أدنى فكرة.'], noir: ['لم يبلغني ذلك.', 'لم أكن على علم.'] }],
  ['علينا أن نرحل.', { old: ['لا بدّ من الرحيل.', 'آن الرحيل.'], literary: ['لا بدّ أن نرحل.', 'آن أن نرحل.'], bare: ['لنذهب.', 'يجب أن نذهب.'], street: ['سنرحل.', 'لنتحرك.'], wry: ['الأفضل أن نرحل.', 'حان وقت الرحيل، على ما أظن.'], noir: ['يحسن أن نرحل.', 'لنرحل.'] }],
  ['علينا أن نتحدث عن الأمر.', { old: ['بيننا حديث في هذا الأمر.'], literary: ['بيننا كلام لا يؤجَّل في الأمر.', 'لا بدّ أن نتحدث في الأمر.'], bare: ['أريد أن أكلّمك في الأمر.', 'نحتاج أن نتكلم عن الأمر.'], street: ['لي معك كلام في الأمر.'], wry: ['حان وقت الحديث الجاد عن الأمر.', 'لنتحدث في الأمر كشخصين عاقلين.'], noir: ['ثمة ما نقوله في الأمر.', 'نتحدث في الأمر. الآن.'] }],
  ['أريد أن أراه.', { old: ['أبتغي رؤيته.', 'أودّ لقاءه.'], literary: ['أودّ أن أراه.'], bare: ['أريد أن أراه.'], street: ['دعني أراه.', 'أريد رؤيته.'], wry: ['كل ما أريده أن أراه.', 'أيمكنني أن أراه؟'], noir: ['أودّ رؤيته.'] }],
  ['لا أستطيع النوم.', { old: ['لا أقوى على النوم.'], literary: ['لا أقوى على النوم.'], bare: ['لا أقدر أن أنام.', 'لا أستطيع أن أنام.'], street: ['لا أقدر على النوم.'], wry: ['مستحيل أن أنام.'], noir: ['لا أقدر على النوم.'] }],
  ['لم أره من قبل.', { old: ['ما رأيته قطّ.', 'ما وقعت عليه عيني قبل اليوم.'], literary: ['ما رأيته قبل اليوم.'], bare: ['لم أره من قبل.', 'لا أعرفه.'], street: ['أول مرة أراه.'], wry: ['لم أره في حياتي.'], noir: ['وجه لا أعرفه.', 'لم أره قبل اليوم.'] }],
  ['لمَ لم تخبرني من قبل؟', { old: ['أكتمتَ عني هذا كله؟', 'لِمَ كتمتَ عني الأمر؟'], literary: ['لِمَ أخفيتَ عني ذلك؟'], bare: ['لماذا لم تقل لي؟'], street: ['وتخبرني الآن؟!', 'لماذا سكتّ؟'], wry: ['وهل كنتَ تنوي إخباري يومًا؟'], noir: ['وأعلم بهذا الآن؟', 'لِمَ لم يبلغني هذا منك؟'] }],
  ['ماذا حدث؟', { old: ['ما الخطب؟', 'ما وراءك؟'], literary: ['ما الذي جرى؟'], bare: ['ما الأمر؟'], street: ['ما المشكلة؟', 'ماذا الآن؟'], wry: ['ما القصة؟', 'ماذا الآن؟'], noir: ['ما الذي جرى؟', 'ما الأمر؟'] }],
  ['سأذهب.', { old: ['سأمضي.', 'أستأذنك في الانصراف.'], literary: ['سأمضي.'], bare: ['أنا ذاهب.'], street: ['أنا راحل.'], wry: ['حسنًا، أنا ذاهب.'], noir: ['سأنصرف.'] }],
  ['انتهى الأمر.', { old: ['قُضي الأمر.'], literary: ['انقضى كل شيء.'], bare: ['انتهى.'], street: ['انتهينا.'], wry: ['وهكذا انتهينا.'], noir: ['انتهى.'] }],
  ['أعرف. أنا آسف.', { old: ['أعلم. فاعذرني.', 'أعلم. لك عليّ العذر.'], literary: ['أعلم. سامحني.'], bare: ['أعرف. آسف.'], street: ['أعرف. غلطتي.'], wry: ['أعرف، أعرف. آسف!'], noir: ['أعلم. المعذرة.'] }],
  ['لا تقلق.', { old: ['هوّن عليك.', 'لا تجزع.'], literary: ['هوّن عليك.'], bare: ['لا بأس.', 'لا تقلق.'], street: ['اهدأ.'], wry: ['استرخِ.', 'لا داعي للذعر.'], noir: ['اطمئن.'] }],
  ['كنت خائفًا.', { old: ['خشيتُ.', 'داخلتني الخشية.'], literary: ['داخلني الخوف.', 'خشيتُ.'], bare: ['خفت.'], street: ['خفت، أعترف.', 'خفت.'], wry: ['متُّ رعبًا.', 'ارتعبت.'], noir: ['لم أكن مطمئنًا.', 'خفت.'] }],
  ['متعب جدًا', { old: ['أنهكني التعب'], literary: ['أضناني التعب'], bare: ['متعب'], street: ['تعبت'], wry: ['متعب إلى حد لا يوصف'], noir: ['متعب'] }],
  ['بدأ الثلج يتساقط. (سرد)', { old: ['وأخذ الثلج يهطل.', 'ونزل الثلج.'], literary: ['راح الثلج يتساقط.', 'وانهمر الثلج.'], bare: ['نزل الثلج.', 'كان الثلج قد نزل.'], street: ['تساقط الثلج.'], wry: ['وتساقط الثلج، بالطبع.'], noir: ['هطل الثلج.', 'وهطل الثلج.'] }],
];
const hashOf = (text) => { let h = 7; for (const c of String(text)) h = (h * 31 + c.codePointAt(0)) >>> 0; return h; };
/** عادات قلم هذا العمل: ثابتة له، لا تتغير بين نداء ونداء. */
const habitsOf = (school, seed) => (PEN_SCHOOLS[school] ? HABITS.flatMap(([neutral, forms], i) => { const ours = forms[school][hashOf(`${seed}|${i}`) % forms[school].length]; return ours === neutral ? [] : [[neutral, ours]]; }) : []);
/** الجمل العادية نفسها بأقلام المدارس، كُتبت باليد: شوكة الرنين لكل صفحة. النموذج وحده كان يكتبها جملة واحدة لكل عمل. */
const FORKS = [
  ['Did you sleep at all?', 'أذقتَ النوم؟', 'أغمض لك جفن؟', 'نمتَ؟', 'هل نمتَ دقيقة؟', 'هل زارك النوم أصلًا؟', 'نمتَ الليلة؟'],
  ["I didn't think you would come.", 'ما حسبتك تجيء.', 'ما ظننتك ستأتي.', 'لم أتوقع مجيئك.', 'لم أحسب أنك ستظهر.', 'مفاجأة. ظننتك لن تأتي.', 'لم أكن أنتظرك.'],
  ['Let me see your hand.', 'أرني كفّك.', 'هات يدك أرَها.', 'أرني يدك.', 'يدك. دعني أراها.', 'هات يدك، لنلقِ نظرة.', 'يدك. أرنيها.'],
  ['What do you want from me?', 'ما بغيتك مني؟', 'ما الذي تبتغيه مني؟', 'ماذا تريد مني؟', 'قل ما تريده مني.', 'وما المطلوب مني بالضبط؟', 'وماذا تريد مني؟'],
  ["I'm not going anywhere.", 'لن أبرح مكاني.', 'لن أفارق هذا المكان.', 'أنا باقٍ هنا.', 'لن أتحرك من هنا.', 'اطمئن، لستُ ذاهبًا إلى أي مكان.', 'لن أغادر.'],
  ['You should have said something.', 'كان حريًّا بك أن تتكلم.', 'كان أولى بك ألا تصمت.', 'كان عليك أن تقول شيئًا.', 'كان عليك أن تفتح فمك.', 'كلمة واحدة كانت تكفي.', 'كان الأجدر أن تتكلم.'],
  ["It's not your fault.", 'لا لوم عليك.', 'لا ذنب لك فيما جرى.', 'ليس ذنبك.', 'لا شأن لك بما حدث.', 'صدّق أو لا تصدّق، ليس ذنبك.', 'لستَ المذنب هنا.'],
  ['Are you scared?', 'أداخلك الخوف؟', 'أخائف أنت؟', 'خائف؟', 'خفتَ؟', 'لا تقل لي إنك خائف.', 'خائف، إذن؟'],
  ["I'll be right back.", 'لن يطول غيابي.', 'سأعود قبل أن تفتقدني.', 'دقيقة وأعود.', 'انتظرني. سأعود.', 'لا تتحرك، ثانية وأعود.', 'لن أتأخر.'],
  ["We don't have much time.", 'الوقت يضيق بنا.', 'الوقت ينفد منا.', 'ليس لدينا وقت كثير.', 'وقتنا ضيق.', 'الوقت، كعادته، ليس في صفنا.', 'الوقت ليس معنا.'],
  ["He's gone.", 'مضى لسبيله.', 'مضى، ولن يعود.', 'ذهب.', 'اختفى.', 'تبخّر.', 'رحل.'],
  ["I don't understand.", 'استغلق عليّ الأمر.', 'لا أفقه ما يجري.', 'لا أفهم.', 'لم أفهم.', 'ضعتُ تمامًا.', 'لم يتضح لي الأمر.'],
  ['Look at me.', 'ارفع بصرك إليّ.', 'انظر في عينيّ.', 'انظر إليّ.', 'عينك في عيني.', 'هنا. انظر إليّ هنا.', 'انظر إليّ.'],
  ["It's quiet. Too quiet.", 'سكونٌ لا يُطمأنّ إليه.', 'صمتٌ أثقل مما ينبغي.', 'هدوء. أكثر من اللازم.', 'هدوء. لا يعجبني.', 'هدوء… هدوء مريب جدًا.', 'هدوء لا يريحني.'],
  ["Stop it. You're hurting him.", 'كفّ يدك عنه، فقد آذيته.', 'كفى! إنك تؤلمه.', 'توقف. أنت تؤلمه.', 'اتركه! أنت تؤذيه.', 'مهلًا مهلًا، أنت تؤلمه!', 'يكفي. أنت تؤذيه.'],
  ['Put that down.', 'ضع ما في يدك.', 'اتركه من يدك.', 'ضعه جانبًا.', 'أنزله. حالًا.', 'ضع ذلك الشيء جانبًا، لو سمحت.', 'ضع ذلك من يدك.'],
  ['That night, the street was empty. (narration)', 'وخلا الطريق تلك الليلة.', 'أقفر الشارع في تلك الليلة.', 'كان الشارع خاليًا ليلتها.', 'لا أحد في الشارع تلك الليلة.', 'وكان الشارع خاليًا، كما يليق بليلة كهذه.', 'لم يكن في الشارع أحد ليلتها.'],
];
const forksOf = (school) => { const at = Object.keys(PEN_SCHOOLS).indexOf(school) + 1; return at ? FORKS.map((f) => ({ source: f[0], arabic: f[at] })) : []; };
const BOOK_PROMPT = `A comic is about to be translated into Arabic, and you decide whose hand it will be translated by. Every work deserves its own translator: someone chosen for this one story, whose Arabic a reader would recognise with the names covered. Arabic teams fail when a sword epic, a quiet family drama and a loud comedy all come out in the same correct, neutral فصحى. You receive the title (if you know the work, use what you know of its tone and its people) and some of its lines. Write the working book that every page of this work will be translated from. Everything stays فصحى, never dialect: the hands differ in height, length, rhythm, word stock, irony and in what they leave unsaid.

Work inside out: hear how an Arab novelist of exactly this kind of story would write its dialogue, then record it as choices another translator could follow blindly. A choice is concrete («الجملة ثلاث كلمات أو أربع، بلا حروف ربط»، «السؤال بالهمزة لا بهل»). Praise and genre words («أسلوب مشوّق»، «مناسب للأكشن») are not choices.
- genre: the closest world.
- quiet: true for a realistic, restrained story whose weight is in ordinary people's words (family, illness, grief, first love, slow life, an intimate film-like drama), even when it holds tears, a quarrel, a joke or one strange turn. false when battles, powers, horror, gags or spectacle are what people come for.
- hand: two or three short Arabic sentences: who this translator is on the page. Height of the language, length and shape of sentences, connectors kept or dropped, how a question is asked, where the warmth or the bite lives.
- narrator: one Arabic sentence: the narration's own temper and rhythm. Not its person or tense: those always follow the line itself.
- manners: one Arabic sentence: how people address each other here, what happens to titles and honorifics, how insults and oaths sound.
- names: one Arabic sentence: what is transliterated and what is translated here (places, techniques, organisations, food, school or army terms).
- avoid: up to five Arabic words or turns that would betray another kind of story in this one.
- daily: these everyday things, each as this work's people would most often say it, at most four Arabic words, in the same order: ${DAILY.join(' / ')}. This is where every hand sounds alike unless it chooses: a warrior does not apologise in the words of a schoolboy, and a comedian does not say yes like a judge. Neutral where neutral is this work's truth.
- voices: up to eight named people (name exactly as in the character list or the lines, original spelling) whose speech is clear. voice: in at most twelve Arabic words, what makes a line theirs with the name covered: length of sentence, favourite kind of word, how they get angry or tease. habit: a turn they repeat, in Arabic, or null. presence: how a human letterer would hear them in every line: plain for nearly everyone, heroes included; lord for a true villain or someone before whom the others lower their eyes; inhuman for a monster, spirit or machine.
- phrases: up to eight expressions, forms of address, techniques or running jokes that come back in this story, with the one Arabic rendering they will always have. Not personal names.
- school: the nearest of these schools of Arabic prose for this work's dialogue: ${Object.entries(PEN_SCHOOLS).map(([k, v]) => `${k} (${v})`).join('; ')}. Judge by how its people talk, not by its setting: a modern gang boss in a palace is still street. Your hand, below, is one particular writer inside that school.
- salt: five or six small Arabic words or turns of attitude that this translator reaches for, the kind that carry a voice without adding a fact, and that the other kinds of story would not use. From the range an Arab writer has: إنما، قطّ، حسبك، أنّى، هيهات، أيا كان / ربما، على الأقل، هكذا فقط، لا أدري / أصلًا، بالضبط، بالمناسبة، بحقك، يا سلام، طبعًا / لو تكرّمت، على ما يبدو، لا بأس.
- samples: six to eight of the lines you were given (source copied exactly), the ones that show the hand best, each in the Arabic only this translator would write. Rewrite the plain draft freely if one is given. These lines will be the tuning fork for every page: natural, spoken, exact in meaning, nothing added.
If an earlier book is given, it is already on the reader's pages: keep everything that holds, word for word, and only add what the new lines teach or correct what they prove wrong.`;
const BOOK_SCHEMA = (faces) => strictObject({
  genre: { type: 'string', enum: [...LUNA_GENRES] }, quiet: { type: 'boolean' }, school: { type: 'string', enum: Object.keys(PEN_SCHOOLS) },
  hand: { type: 'string' }, narrator: { type: 'string' }, manners: { type: 'string' }, names: { type: 'string' }, avoid: { type: 'array', items: { type: 'string' } },
  daily: { type: 'array', items: { type: 'string' } }, salt: { type: 'array', items: { type: 'string' } },
  voices: listOf({ name: { type: 'string' }, voice: { type: 'string' }, habit: nullable('string'), presence: { type: 'string', enum: ['plain', 'lord', 'inhuman'] } }),
  phrases: listOf({ source: { type: 'string' }, arabic: { type: 'string' } }),
  samples: listOf({ source: { type: 'string' }, arabic: { type: 'string' } }),
  ...(faces.length ? { faces: { type: 'array', items: { type: 'string', enum: faces.map((f) => f.id) } } } : {}),
});
/** أحدث صيغة للدفتر: عمل دفتره أقدم أو طابعه القديم وحده يُبنى له دفتر. */
export const BOOK_VERSION = 1;
const BOOK_EFFORT = 'medium';
const BOOK_LIMITS = { voices: 16, phrases: 24, samples: 10 };

/** نداء خلفي يرجع JSON واحدًا كاملًا. `value` فارغة إن تعذّر، والكلفة مسجّلة في الحالين. */
async function askJson({ prompt, content, name, schema, images = 0, tier, model, call, effort = 'low', limit = 3000 }) {
  let response;
  try {
    response = await call({
      model, store: false, stream: true, stream_options: { include_obfuscation: false }, reasoning: { effort }, max_output_tokens: limit,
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
 * يبني دفتر العمل: `lines` ‏`[{ source, arabic? }]` (الأصل وحده يكفي، فيُبنى مع أول دفعة لا بعدها). `faces`: مكتبة خط
 * الحوار ‏`[{ id, note }]`. يرجع `{ book, usd }`، أو `{ usd }` وحده إن تعذّر. النداء خلفي: لا فقاعة تنتظره.
 */
export async function buildLunaBook({ title, lines, earlier = null, characters = [], faces = [], effort = BOOK_EFFORT, tier = null, model = LUNA_MODEL, call }) {
  const text = [
    `Work: ${title ?? 'unknown'}.`,
    earlier ? `Earlier book:\n${JSON.stringify({ ...earlier, v: undefined, face: undefined, builds: undefined })}` : null,
    characters.length ? `Characters: ${characters.map((c) => `${c.name} (${c.arabic}${c.gender && c.gender !== 'unknown' ? `, ${c.gender}` : ''})`).join('، ')}` : null,
    faces.length ? `faces: the three typefaces this work's dialogue could wear for its whole life, best first. They must read comfortably for hours and belong to this story's world, not to a mood:\n${faces.map((f) => `- ${f.id}: ${f.note}`).join('\n')}` : null,
    `Lines:\n${lines.slice(0, 120).map((l) => `- ${JSON.stringify(readableCase(l.source))}${l.arabic ? ` ⇒ ${l.arabic}` : ''}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');
  const { usd, value } = await askJson({ prompt: BOOK_PROMPT, content: [{ type: 'input_text', text }], name: 'work_book', schema: BOOK_SCHEMA(faces), tier, model, call, effort, limit: 12000 });
  const book = value && cleanBook(value, characters, faces);
  return book ? { usd, book: { ...book, seed: title ?? '' } } : { usd };
}

/** عامية تتسلل إلى دفتر تنتشر في العمل كله (قيس: «ما توقعتك تجي»). */
const DIALECT = /(?<![\p{L}])(?:وش|ليش|ايش|إيش|شلون|كيفك|مو|موب|مش|هيك|هلأ|هلق|الحين|دحين|شو|بدي|بدك|عايز|عاوز|كده|كدا|إحنا|احنا|لسه|لسا|زي|برضو|جاي|تجي|يجي|أجي|زلمة|معليش|منيح|كويس|ماشي|طب)(?![\p{L}])/u;
const arabicOnly = (value, max) => { const v = trimmed(value, max); return v && /[\u0600-\u06FF]/.test(v) && !/[A-Za-z]{2,}/.test(v) && !DIALECT.test(v) ? v : null; };
/** الهدوء يحكم خط العمل كله، فلا يكفيه رأي واحد: شرير، أو عالم قتال، أو قلم غير الواقعي ينقضه (قيس: شاي مسموم عُدّ هادئًا). */
const SPECTACLE = new Set(['murim', 'hunter', 'fantasy', 'royal', 'horror', 'comedy', 'crime', 'scifi']);
/** ما يدخل الدفتر: عربي حيث يجب، ولا اسم يُخترع، ولا وجه خط من خارج المكتبة. */
function cleanBook(raw, characters, faces) {
  const hand = arabicOnly(raw.hand, 500);
  if (!hand) return null;
  const pairs = (list, max) => (Array.isArray(list) ? list : []).flatMap((p) => { const [source, arabic] = [trimmed(p?.source, 200), arabicOnly(p?.arabic, 240)]; return source && arabic ? [{ source, arabic: tidyArabic(arabic) }] : []; }).filter((p) => godFine(p.source, p.arabic)).slice(0, max);
  return {
    v: BOOK_VERSION, genre: LUNA_GENRES.includes(raw.genre) ? raw.genre : null, quiet: raw.quiet === true && raw.school === 'bare' && !SPECTACLE.has(raw.genre) && !(raw.voices ?? []).some((v) => ['lord', 'inhuman'].includes(v?.presence)), school: PEN_SCHOOLS[raw.school] ? raw.school : 'bare', hand,
    narrator: arabicOnly(raw.narrator, 240), manners: arabicOnly(raw.manners, 240), names: trimmed(raw.names, 240),
    avoid: (Array.isArray(raw.avoid) ? raw.avoid : []).flatMap((w) => arabicOnly(w, 40) ?? []).slice(0, 5),
    salt: (Array.isArray(raw.salt) ? raw.salt : []).flatMap((w) => arabicOnly(w, 30) ?? []).slice(0, 6),
    daily: Object.fromEntries(DAILY.flatMap((en, i) => { const ar = arabicOnly(raw.daily?.[i], 60); return ar ? [[en, ar]] : []; })),
    voices: (raw.voices ?? []).slice(0, 8).flatMap((v) => (trimmed(v.name, 120) && arabicOnly(v.voice, 160) ? [{ name: characters.find((c) => sameName(c.name, v.name) || sameName(c.arabic, v.name))?.name ?? trimmed(v.name, 120), voice: arabicOnly(v.voice, 160), habit: arabicOnly(v.habit, 60), presence: ['lord', 'inhuman'].includes(v.presence) ? v.presence : null }] : [])),
    phrases: pairs(raw.phrases, 8), samples: pairs(raw.samples, 8),
    faces: [...new Set(Array.isArray(raw.faces) ? raw.faces : [])].filter((id) => faces.some((f) => f.id === id)).slice(0, 3),
  };
}
const godFine = (source, arabic) => validateGodTranslation(source, arabic);

/**
 * الدفتر يكبر ولا يتبدل: ما ثبت من صوت أو عبارة أو خط يبقى حرفًا، والجديد يُضاف. الوصف نفسه يُصحَّح مرة واحدة: أول بناء من
 * صفحات قليلة، والثاني من فصل كامل، ثم يثبت.
 */
export function growBook(old, found) {
  if (!old || old.v !== BOOK_VERSION) return { ...found, builds: 1 };
  const settled = (old.builds ?? 1) >= 2;
  const from = settled ? old : found;
  const join = (key, same) => [...old[key], ...found[key].filter((x) => !old[key].some((y) => same(x, y)))].slice(0, BOOK_LIMITS[key]);
  const samePhrase = (x, y) => squash(x.source) === squash(y.source);
  return {
    v: BOOK_VERSION, builds: (old.builds ?? 1) + 1, genre: from.genre ?? old.genre, quiet: from.quiet,
    hand: from.hand, narrator: from.narrator ?? old.narrator, manners: from.manners ?? old.manners, names: from.names ?? old.names, avoid: from.avoid.length ? from.avoid : old.avoid,
    daily: settled ? old.daily : { ...found.daily, ...old.daily }, school: old.school, seed: old.seed, salt: settled || !found.salt.length ? old.salt : found.salt,
    voices: join('voices', (x, y) => sameName(x.name, y.name)), phrases: join('phrases', samePhrase), samples: join('samples', samePhrase),
    faces: old.faces.length ? old.faces : found.faces, ...(old.face ? { face: old.face } : {}),
  };
}

/** متى يُبنى ومتى يكبر: مع أول كلام يكفي، ثم بعد نحو فصل، ثم كلما تضاعف المقروء أربع مرات. */
export const bookDue = ({ book, pages, builtAt }) => !book || book.v !== BOOK_VERSION || pages >= Math.max(24, (builtAt ?? 0) * 4);

/** صوت شخصية كما يُحفظ معها ويُقرأ في سياق كل نداء. */
export const voiceLine = (v) => `${v.voice}${v.habit ? `، ولازمته «${v.habit}»` : ''}`.slice(0, 220);

/** خط الحوار للعمل: أول اختيارات الدفتر غير المستعمل في الأعمال القريبة، وإلا أقلها استعمالًا. */
export function pickFace(faces, taken = []) {
  const uses = (id) => taken.filter((t) => t === id).length;
  return [...(faces ?? [])].sort((a, b) => uses(a) - uses(b))[0] ?? null;
}

function bookText(book, sources) {
  const text = ` ${sources.map((x) => String(x).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')).join(' ')} `;
  const turns = habitsOf(book.school, book.seed);
  const phrases = book.phrases.filter((p) => text.includes(String(p.source).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()));
  return [
    `This work has its own translator, and on these pages you are that person. The book you work from:`,
    `- Hand: ${book.hand}`,
    book.narrator ? `- Narration (whoever says "I" in the original says أنا in Arabic): ${book.narrator}` : null, book.manners ? `- Manners: ${book.manners}` : null, book.names ? `- Names: ${book.names}` : null,
    book.avoid?.length ? `- Never here: ${book.avoid.join('، ')}` : null,
    Object.keys(book.daily ?? {}).length ? `- Everyday words in this work's mouth (bend them to the speaker's sex, number and mood): ${Object.entries(book.daily).map(([en, ar]) => `${en} → ${ar}`).join(' | ')}` : null,
    turns.length ? `- Turns of this hand. Whenever a line calls for the first shape, build it in the second (same meaning, bent to who speaks to whom), unless it would sound forced in that mouth: ${turns.map(([a, ours]) => `«${a}» → «${ours}»`).join(' | ')}` : null,
    book.salt?.length ? `- Its salt, a grain or two on a whole page and none on most lines, only where the original already has that attitude; never as an added fact, and never bending a statement into a question or a doubt: ${book.salt.join('، ')}` : null,
    book.voices?.length ? `- How they speak, each unlike the other: ${book.voices.map((v) => `${v.name}: ${voiceLine(v)}${v.presence ? ` (always lettered ${v.presence})` : ''}`).join(' | ')}` : null,
    phrases.length ? `- Always the same: ${phrases.map((p) => `${JSON.stringify(p.source)} → ${p.arabic}`).join(' | ')}` : null,
    `- Lines already in this hand. Hear them before you write: they outrank the team's reference translations, and on a line no list covers they show how far from the neutral sentence this hand stands, with the meaning intact:\n${[...forksOf(book.school), ...(book.samples ?? [])].map((p) => `  ${JSON.stringify(p.source)} → ${p.arabic}`).join('\n')}`,
  ].filter(Boolean).join('\n');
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
const overlap = (a, b) => {
  if (!Array.isArray(a) || !Array.isArray(b)) return 0;
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  const area = (r) => (r[2] - r[0]) * (r[3] - r[1]);
  return w > 0 && h > 0 ? (w * h) / (area(a) + area(b) - w * h) : 0;
};
/** موضع المنطقة بالألف من صفحتها: يُحفظ مع عربيها، فلا يهم بأي مقاس صُغّرت الصورة. */
export const placeOf = (box, width, height) => (Array.isArray(box) && width && height ? box.map((v, i) => Math.round((1000 * v) / (i % 2 ? height : width))) : null);

export function matchSaved(asked, saved) {
  const said = (r) => (typeof r?.arabic === 'string' && r.arabic.trim() !== '') || (r?.arabic === null && SILENT.includes(r.kind));
  const left = new Set((saved ?? []).filter((r) => r && typeof r === 'object'));
  const found = new Map();
  const byId = new Map([...left].map((r) => [r.id, r]));
  for (const region of asked) {
    if (region.reread) continue;
    const hit = byId.get(region.id);
    if (hit && samePlace(utterance(region.source), utterance(hit.source), hit.arabic) && left.delete(hit)) found.set(region.id, hit);
    else if (!region.source?.trim() && region.at) {
      // مقصوصة لا نص لها عند الجهاز: موضعها على الصورة نفسها يكفي
      const near = [...left].filter((r) => said(r) && overlap(r.at, region.at) > 0.5).sort((a, b) => overlap(b.at, region.at) - overlap(a.at, region.at))[0];
      if (near && left.delete(near)) found.set(region.id, { ...near, id: region.id });
    }
  }
  // قراءة ثانية طُلبت: الجواب القديم لا يُعاد ولا يبقى في المحفوظ. وقراءة ثانية سبقت للمكان نفسه جواب لها، فلا يدفعها عضو آخر
  for (const region of asked) {
    if (!region.reread) continue;
    const here = [...left].filter((r) => r.id === region.id || overlap(r.at, region.at) > 0.5);
    const prior = here.find((r) => said(r) && r.reread && (region.reread === 'review' || r.reread === 'touch' || r.arabic));
    for (const r of here) left.delete(r);
    if (prior) found.set(region.id, { ...prior, id: region.id });
  }
  // محفوظ صامت بلا سبب مكتوب (قبل أن يُميَّز المتروك بقصد): صوت الحلق عربيه معروف بلا نداء، وما يبدو كلامًا يُسأل عنه مرة
  for (const region of asked) {
    const hit = found.get(region.id);
    if (!hit || hit.arabic || hit.left || !SILENT.includes(hit.kind)) continue;
    const source = region.source || hit.source;
    const cry = isBalloon(region) ? cryArabic(source) : null;
    if (cry) found.set(region.id, { ...hit, kind: 'speech', arabic: cry });
    else if ((isBalloon(region) && hit.kind === 'sfx') || secondLook({ ...region, source }, hit.kind)) found.delete(region.id);
  }
  const open = asked.filter((r) => !r.reread && !said(found.get(r.id))).map((region) => ({ region, text: utterance(region.source) }));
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
  if (found.size) for (const { region, text } of open) if (!text.words.length && !Number.isInteger(region.crop) && !found.has(region.id)) found.set(region.id, { id: region.id, source: region.source, kind: 'sign', left: 'empty', arabic: null, speaker: null });
  return { regions: asked.flatMap((r) => found.get(r.id) ?? []), rest: spare.filter((s) => (s.text.words.length || s.old.at) && left.has(s.old)).map((s) => s.old) };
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
  const lasting = [...(memory?.characters ?? []).filter((c) => c.presence), ...(memory?.book?.voices ?? []).filter((v) => v.presence), ...cast];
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
  // خط واحد للعمل كله: حتى حديث النفس
  return out.map(({ recipe: _none, ...r }) => ({ ...r, kind: r.kind === 'thought' ? 'speech' : r.kind, mood: ['system', 'title'].includes(r.mood) ? r.mood : 'calm', emphasis: r.mood === 'title' ? r.emphasis : [] }));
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
