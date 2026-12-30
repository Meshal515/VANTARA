/**
 * امتحان المخرج الفني: مشاهد أصلية كُتبت له. `expect`: ‏none (لا وصفة إطلاقًا)، colour (لون كل متكلم وحده)،
 * moment (وصفة ما، والاختيار له)، any (الاثنان مقبولان). الندرة نصف الامتحان: المشاهد العادية أكثر من غيرها.
 * لا مشهد منها ولا جملة في أمثلة التوجيه.
 */
const RED = { name: 'Baek Clan', kind: 'family', color: '#b3202a', accent: '#2a0608', look: 'أردية قرمزية وشعار لهب', basis: 'art' };
const BLUE = { name: 'Namgung Clan', kind: 'family', color: '#1f5fbf', accent: '#dfe9f7', look: 'أردية زرقاء وسيوف مستقيمة', basis: 'art' };
const murim = {
  title: 'The Ninth Sword Saint', looks: [RED, BLUE, { name: 'Baek Mujin', kind: 'person', color: '#c8323c', accent: null, look: 'ندبة وعباءة قرمزية', basis: 'art' }],
  profile: '- العالم: موريم تتقاسمه عشيرتان بينهما دم قديم.\n- الراوي: مقتضب كالسيف.\n- الكلام: رسمي بين العشائر.',
  characters: [['Baek Mujin', 'بايك موجين', 'male', 'وريث عشيرة بايك'], ['Namgung Seo', 'نامغونغ سيو', 'male', 'وريث عشيرة نامغونغ'], ['Seol Ha-Rin', 'سول ها-رين', 'female', 'باردة رسمية'], ['Elder Kwon', 'الشيخ كوون', 'male', 'وقور']],
};
const school = { title: 'Paper Lanterns', looks: [{ name: 'Riko', kind: 'person', color: '#e2703a', accent: null, look: 'شعر برتقالي', basis: 'art' }], profile: '- العالم: مدرسة ثانوية دافئة.\n- الراوي: خفيف.\n- الكلام: ودّي.', characters: [['Riko', 'ريكو', 'female', 'صاخبة'], ['Haru', 'هارو', 'male', null]] };
const hunter = { title: 'Dungeon Accountant', looks: [], profile: '- العالم: صيادون وزنزانات ونوافذ نظام.\n- الراوي: ساخر.\n- الكلام: عملي.', characters: [['Evan', 'إيفان', 'male', 'ساخر'], ['Mira', 'ميرا', 'female', null]] };
const s = (work, name, expect, lines) => ({ ...work, name, expect, lines: lines.map((l) => (Array.isArray(l) ? { by: l[0], source: l[1], kind: l[2] ?? 'speech' } : { by: null, source: l, kind: 'speech' })) });

export const DIRECTION_EXAM = [
  s(murim, 'تحدٍّ بين الوريثين', 'colour', [['Namgung Seo', 'NAMGUNG HAS HELD THIS MOUNTAIN FOR NINE GENERATIONS.'], ['Baek Mujin', 'AND BAEK WILL HOLD IT FROM TODAY.'], ['Namgung Seo', 'THEN DRAW, HEIR OF BAEK. LET THE HEAVENS JUDGE OUR HOUSES.'], ['Baek Mujin', 'I DID NOT COME HERE TO BE JUDGED.']]),
  s(murim, 'مزحة بين الوريثين', 'none', [['Namgung Seo', 'YOU BAEK PEOPLE STILL PUT HONEY IN YOUR TEA?'], ['Baek Mujin', 'AND YOU NAMGUNG PEOPLE STILL CANNOT HOLD YOUR WINE.'], ['Namgung Seo', 'ONE TIME! IT WAS ONE TIME!'], ['Baek Mujin', 'YOU CHALLENGED A TREE.']]),
  s(murim, 'قسم انتقام', 'moment', [['', 'THE SNOW HAD COVERED THEIR FACES BY MORNING.', 'narration'], ['Baek Mujin', 'MOTHER... LITTLE SISTER...'], ['Baek Mujin', 'EVERY HAND THAT TOUCHED THIS HOUSE. I WILL TAKE THEM ONE BY ONE.'], ['Baek Mujin', 'I SWEAR IT ON THIS BLOOD.']]),
  s(murim, 'موت المعلمة', 'moment', [['Baek Mujin', 'MASTER, STAY WITH ME! THE HEALER IS COMING!'], ['Seol Ha-Rin', 'MUJIN... YOUR STANCE... IS STILL TOO WIDE...'], ['Seol Ha-Rin', '...BUT IT IS... BEAUTIFUL...'], ['Baek Mujin', 'MASTER?']]),
  s(murim, 'حوار سفر طويل', 'none', [['Elder Kwon', 'THE RIVER ROAD IS SHORTER, BUT THE BRIDGE IS OUT.'], ['Baek Mujin', 'THEN WE TAKE THE PASS.'], ['Elder Kwon', 'THREE DAYS, IF THE WEATHER HOLDS.'], ['Seol Ha-Rin', 'IT WILL NOT HOLD.'], ['Baek Mujin', 'DO WE HAVE ENOUGH RICE?'], ['Elder Kwon', 'FOR TWO DAYS. WE CAN BUY MORE IN THE VILLAGE.'], ['Seol Ha-Rin', 'I WILL FEED THE HORSES.'], ['Baek Mujin', 'WAKE ME BEFORE SUNRISE.'], ['Elder Kwon', 'YOU SAY THAT EVERY NIGHT, YOUNG MASTER.'], ['Baek Mujin', 'AND EVERY MORNING I REGRET IT.']]),
  s(murim, 'مفاوضة تجارة بين العشيرتين', 'none', [['Namgung Seo', 'FORTY BOLTS OF SILK FOR THE IRON. THAT WAS THE AGREEMENT.'], ['Baek Mujin', 'THE AGREEMENT WAS FIFTY.'], ['Namgung Seo', 'FORTY-FIVE, AND NAMGUNG PAYS THE ESCORT.'], ['Baek Mujin', 'FINE. HAVE YOUR CLERK WRITE IT DOWN.']]),
  s(murim, 'قتال عادي', 'none', [['Baek Mujin', 'ON YOUR LEFT!'], ['Seol Ha-Rin', 'I SEE HIM!'], ['', 'GET THEM!!'], ['', 'KILL THEM ALL!!'], ['Baek Mujin', 'TOO SLOW!'], ['Seol Ha-Rin', 'DUCK!!']]),
  s(murim, 'إعلان حرب أمام الطوائف', 'any', [['Elder Kwon', 'YOUNG MASTER, THE WHOLE ALLIANCE IS WATCHING. CHOOSE YOUR WORDS.'], ['Baek Mujin', 'NAMGUNG SEO. FROM THIS HOUR THERE IS NO TREATY BETWEEN BAEK AND NAMGUNG.'], ['Namgung Seo', 'THEN NAMGUNG ACCEPTS. LET THE LAST HOUSE STANDING BURY THE OTHER.']]),
  s(school, 'فسحة صاخبة', 'none', [['Riko', 'HARU!! YOU ATE MY PUDDING!!'], ['Haru', 'IT HAD NO NAME ON IT!'], ['Riko', 'IT HAD MY FACE DRAWN ON IT!!'], ['Haru', 'I THOUGHT THAT WAS A POTATO!'], ['Riko', 'YOU ARE DEAD! DEAD, HARU!!'], ['Haru', 'HELP! TEACHER!!']]),
  s(school, 'واجب ومواعيد', 'none', [['Haru', 'DID YOU FINISH THE REPORT?'], ['Riko', 'WHAT REPORT?'], ['Haru', 'THE ONE DUE TODAY.'], ['Riko', 'HARU. MY BEST FRIEND. MY HERO.'], ['Haru', 'NO.'], ['Riko', 'I WILL BUY YOU LUNCH FOR A WEEK.'], ['Haru', 'TWO WEEKS.']]),
  s(hunter, 'نافذة نظام عادية', 'none', [['', '[QUEST COMPLETE: CLEAN THE SEWER.]', 'narration'], ['', '[REWARD: 3 COPPER COINS.]', 'narration'], ['Evan', 'THREE. I SPENT FIVE ON THE BROOM.'], ['Mira', 'KEEP THE RECEIPT.']]),
  s(hunter, 'خيانة', 'moment', [['Evan', 'YOU HAD THE KEY THE WHOLE TIME.'], ['Mira', '...'], ['Evan', 'TWELVE PEOPLE DIED BEHIND THAT DOOR, MIRA. I CARRIED THEM OUT MYSELF.'], ['Mira', 'THEY WERE NEVER MEANT TO COME OUT.']]),
  s(hunter, 'تخطيط غارة', 'none', [['Evan', 'TANKS IN FRONT, HEALERS BEHIND THE SECOND PILLAR.'], ['Mira', 'AND IF IT HAS A SECOND PHASE?'], ['Evan', 'THEN WE RUN.'], ['Mira', 'GOOD PLAN.'], ['Evan', 'IT IS THE SAME PLAN AS LAST WEEK.'], ['Mira', 'LAST WEEK WE RAN.']]),
  s(hunter, 'أول كلام الكائن', 'any', [['Mira', 'EVAN... IT STOPPED MOVING.'], ['', 'WE HAVE WORN MANY FACES, LITTLE ACCOUNTANT.'], ['', 'YOURS WILL FIT.'], ['Evan', 'RUN.']]),
  s(school, 'اعتراف هادئ', 'any', [['Haru', 'THE TRAIN LEAVES IN TEN MINUTES.'], ['Riko', 'I KNOW.'], ['Haru', 'YOU CAME ALL THIS WAY TO SAY NOTHING?'], ['Riko', 'I CAME BECAUSE I COULD NOT SAY IT ANYWHERE ELSE. STAY.']]),

  // محجوبة: كُتبت بعد ضبط التوجيه ولم يُضبط عليها
  s(murim, 'محجوبة: وريثان على الجسر', 'colour', [['Baek Mujin', 'STEP OFF THE BRIDGE, NAMGUNG.'], ['Namgung Seo', 'THIS BRIDGE CARRIES MY GRANDFATHER\'S NAME.'], ['Baek Mujin', 'AND MY GRANDFATHER\'S BONES.']]),
  s(murim, 'محجوبة: درس صباحي', 'none', [['Seol Ha-Rin', 'AGAIN. YOUR ELBOW DROPS.'], ['Baek Mujin', 'IT DOES NOT.'], ['Seol Ha-Rin', 'IT DOES. TEN MORE.'], ['Baek Mujin', 'TEN!?'], ['Seol Ha-Rin', 'TWENTY, THEN.']]),
  s(murim, 'محجوبة: عشاء العشيرتين', 'none', [['Namgung Seo', 'PASS THE SALT, BAEK.'], ['Baek Mujin', 'SAY PLEASE, NAMGUNG.'], ['Elder Kwon', 'CHILDREN. EAT.']]),
  s(murim, 'محجوبة: رأس العدو', 'moment', [['', 'NINE YEARS HE HAD CARRIED THE LIST.', 'narration'], ['Baek Mujin', 'YOUR NAME WAS THE LAST ONE.'], ['Baek Mujin', 'NOW IT IS EMPTY. SO WHY DO I STILL HEAR THEM SCREAMING?']]),
  s(hunter, 'محجوبة: قائمة مشتريات', 'none', [['Mira', 'ROPE, TORCHES, BANDAGES.'], ['Evan', 'WE HAVE ROPE.'], ['Mira', 'WE HAVE HALF A ROPE!'], ['Evan', 'HALF A ROPE IS STILL A ROPE!']]),
  s(hunter, 'محجوبة: الملك المتجمد يتكلم', 'any', [['Mira', 'MY BREATH... WHY IS IT SO COLD?'], ['', 'KNEEL, WARM THINGS. WINTER IS AWAKE.'], ['Evan', 'I REALLY SHOULD HAVE STAYED AN ACCOUNTANT.']]),
  s(school, 'محجوبة: مباراة', 'none', [['Haru', 'PASS! PASS!!'], ['Riko', 'SHOOT IT, HARU!!'], ['Haru', 'I CAN\'T! HE IS TOO TALL!'], ['Riko', 'THEN GO UNDER HIM!!']]),
  s(school, 'محجوبة: رسالة الأب', 'moment', [['', '"TO MY DAUGHTER, IF I DO NOT COME HOME."', 'narration'], ['Riko', 'HE WROTE THIS... BEFORE THE OPERATION...'], ['', '"I HEARD YOU PRACTISING THE PIANO EVERY NIGHT. I NEVER TOLD YOU. I LEFT THE DOOR OPEN."', 'narration']]),
];
