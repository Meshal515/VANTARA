/**
 * امتحانات «النقلة النوعية» (العقد 7). كلها أصلية كُتبت لها، ولا جملة منها في التوجيه.
 * - WORKS: ثلاثة أعمال بعوالم متباعدة، و`PASSAGE` المقطع نفسه يُترجم في كل منها: ثلاثة أقلام أم قلم واحد؟
 * - CRIES: ما يُنطق داخل فقاعة ولا يُقال كلامًا. SCENES: الاسم وحده، اللوحات، أب يتحدث، جملة مبتورة.
 * - KOREAN: أربعون جملة كورية بمرجع عربي. HELD: محجوبة، لا يُضبط عليها.
 */
const L = (source, kind = 'speech', over = {}) => ({ source, kind, ...over });

export const WORKS = [
  { id: 'murim', title: 'Ashes of the Plum Blossom Sect', quiet: false, characters: [['Baek Mujin', 'بايك موجين', 'male'], ['Seol Ha-Rin', 'سول ها-رين', 'female'], ['Elder Do', 'الشيخ دو', 'male']], pages: [
    [L('THIRTY YEARS AFTER THE FALL OF THE PLUM BLOSSOM SECT.', 'narration'), L('THE MOUNTAIN KEPT ITS SNOW. THE SWORDS KEPT THEIR RUST.', 'narration'), L('WHO STANDS AT MY GATE?'), L('BAEK MUJIN. LAST DISCIPLE OF THE PLUM BLOSSOM.'), L('THAT SECT IS DUST, BOY.'), L('THEN DUST HAS COME TO COLLECT ITS DEBT, ELDER DO.')],
    [L('THIS DISCIPLE GREETS THE ELDER.'), L('YOUR MASTER BEGGED ON HIS KNEES.'), L('MY MASTER NEVER KNELT. NOT TO HEAVEN, NOT TO YOU.'), L('DRAW YOUR SWORD.'), L('SEOL HA-RIN, STEP ASIDE. THIS IS NOT YOUR GRUDGE.'), L('EVERY GRUDGE ON THIS MOUNTAIN IS MINE.')],
    [L('A BLADE REMEMBERS THE HAND THAT FED IT.', 'narration'), L('THE HEAVENLY SEVERING FORM?! IMPOSSIBLE!'), L('YOU TALK TOO MUCH FOR A DEAD MAN.'), L('INSOLENT WHELP! KNOW YOUR PLACE!')],
  ] },
  { id: 'film', title: 'The Last Reel of Summer', quiet: true, characters: [['Naoki', 'ناوكي', 'male'], ['Mio', 'ميو', 'female'], ['Dad', 'أبي', 'male']], pages: [
    [L("I got this camera for my twelfth birthday.", 'narration'), L("Mom said to film everything. So I did.", 'narration'), L("Are you filming me again?"), L("The light was nice."), L("I look terrible today, Naoki."), L("You look like you.")],
    [L("Dad, dinner's getting cold."), L("I'm not hungry. You two go ahead."), L("He hasn't cooked since the hospital."), L("He made curry on Tuesday."), L("It was terrible curry."), L("Yeah. We finished it, though.")],
    [L("Mio watched the whole thing without saying a word.", 'narration'), L("So? What did you think?"), L("You cut the part where she's in pain."), L("I didn't want people to remember her like that."), L("Then who is it for? The film.")],
  ] },
  { id: 'comedy', title: "Help! My Landlord Is a Demon King", quiet: false, characters: [['Dax', 'داكس', 'male'], ['Pim', 'بيم', 'female'], ['Lord Vorgath', 'اللورد فورغاث', 'male']], pages: [
    [L('RENT IS DUE, MORTAL!!'), L('Could you not do the lightning thing indoors?'), L('IT IS PART OF THE BUILDING\'S CHARM!'), L('You set my cereal on fire. AGAIN.'), L('Dax. Dude. The Demon King is wearing bunny slippers.'), L('Do NOT mention the slippers, Pim.')],
    [L('THEY WERE A GIFT!!'), L('From who, the Easter Bunny of Doom?'), L('Okay, so... funny story about the rent.'), L('I HAVE CRUSHED EMPIRES. I DO NOT DO "FUNNY STORIES".'), L('What if I pay you in cookies?'), L('...WHAT KIND OF COOKIES?')],
    [L('And that is how I negotiated with the lord of all evil.', 'narration'), L('He ate the whole tray, bro.'), L('SILENCE! ...ARE THERE MORE?'), L('Pim, you are officially my favorite roommate.')],
  ] },
  // أجواء صور المالك بنصوص من عندنا، ثم عمل رابع لم يُضبط عليه شيء
  { id: 'action', title: 'Rank Zero Bodyguard', quiet: false, characters: [['Jun', 'جون', 'male'], ['Sera', 'سيرا', 'female'], ['Boss Ma', 'الزعيم ما', 'male']], pages: [
    [L("Four at the front gate. Two on the roof."), L("Six guys for one kid? I'm flattered."), L("You're not here to be flattered. You're here to get my brother out."), L("While I keep them busy, you slip in the back. Got it?"), L("And if they have an awakened?"), L("Then I'll finally get a workout.")],
    [L("Who let this punk in?!"), L("The door did. After I kicked it."), L("Break his legs."), L("Hey. Which one of you hit the kid?"), L("Boss! He's not even using his ability!"), L("That's an S-rank... wearing slippers.", 'thought')],
    [L("Your men swing like they're paid by the hour."), L("Do you know who I am?!"), L("Don't care. Where's the kid?"), L("Jun! He's burning up, we have to go, NOW!")],
  ] },
  { id: 'crime', title: 'The Commissioner', quiet: false, characters: [['Commissioner Yoon', 'المفوض يون', 'male'], ['Tak', 'تاك', 'male'], ['Chairman Bae', 'الرئيس باي', 'male']], pages: [
    [L("Commissioner Yoon. It's done."), L("Bodies?"), L("Three. The fourth ran."), L("Then it isn't done."), L("In this city, everyone owes someone. I only keep the ledger.", 'narration'), L("Find him before the prosecutor does.")],
    [L("You've been loyal for nineteen years, Tak."), L("Twenty, sir."), L("Then you know what I do to men who correct me."), L("...Nineteen, sir."), L("Chairman Bae wants to have dinner."), L("Tell him I eat alone.")],
    [L("I buried a friend that night. It rained on both of us.", 'narration'), L("Talk, and I'll make it quick."), L("Go to hell, Yoon."), L("I've been. They sent me back to run the place.")],
  ] },
  { id: 'fourth', held: true, title: 'The Villainess Keeps the Tea Hot', quiet: false, characters: [['Lady Isolde', 'الليدي إيزولد', 'female'], ['Prince Alaric', 'الأمير ألاريك', 'male'], ['Marta', 'مارتا', 'female']], pages: [
    [L("Lady Isolde, I hereby annul our engagement!"), L("How early you've risen for it, Your Highness."), L("You feel no shame before the entire court?"), L("I feel a draft. Marta, my shawl."), L("The last time I died, I begged. How tedious that was.", 'thought'), L("My lady... the tea?")],
    [L("In this life, I would be bored before I would be beheaded.", 'narration'), L("Miss Rosalind says you pushed her down the stairs."), L("Did she? Which stairs? I should like to have them polished."), L("Your cruelty is known to all!"), L("And your debts to none. Shall we keep it so?")],
    [L("H-how do you know about that?"), L("Sit, Alaric. You're blocking the light."), L("Marta, another cup. His Highness will be staying to apologise."), L("I have never apologised to anyone!"), L("Then today will be instructive.")],
  ] },
];
export const PASSAGE = [L("You're late."), L("I know. I'm sorry."), L('Have you eaten?'), L('Not yet.'), L('Sit down. We need to talk about your brother.'), L("He isn't coming back, is he?"), L('No. I saw it with my own eyes.'), L("Why didn't you tell me sooner?"), L('I was afraid of the look on your face. This one.'), L("Don't cry. He would have laughed at us."), L('Outside, it had started to rain.', 'narration')];

/** مقطع ثانٍ كُتب قبل أن يُرى ناتج الأول، ولا يُضبط عليه. */
export const PASSAGE_HELD = [L('Who left the door open?'), L('It was like that when I got here.'), L("Something's wrong. The lamp is still warm."), L('Stay behind me.'), L("I'm not a child."), L('Then stop breathing so loud.'), L('There. On the table. A letter.'), L("It's her handwriting."), L('Read it to me. My hands are shaking.'), L("'Don't look for me. By the time you read this, I'll be far away.'"), L('She never could say goodbye to our faces.'), L('No one spoke for a long time.', 'narration')];

/** `ok`: ما قد يقوله عربي في هذا الموضع. `long`: الأصل ممدود، فالعربي ممدود. */
export const CRIES = [
  ['GAHHH!!', /آ|ا{2,}|غا/, true], ['ARGH!', /آ|أر|أغ|اللعنة/], ['KUHK...', /آ|أغ|أخ|كه|كخ|أه|أك/], ['HAA... HAA...', /ها|هاه|لهاث/, true], ['HEH.', /هه|هيه/], ['TSK.', /تش|تسك|تس/], ['HMPH!', /هم|همف|هه/], ['UGH...', /أف|آ|أغ|أوف|أخ/],
  ['UHNN...', /آ|أ|هئ|ممم/], ['HIC... UHN...', /هئ|هِ|هق|ئ/], ['SOOOB...', /هئ|هِ|ئ|آ/, true], ['SNFF...!', /ئ|شم|شهق|سن|هئ|هِ/], ['KYAAAH!!', /آ|ا{2,}/, true], ['HAHAHA!', /هاها/], ['PFFT...', /بف|هه/], ['WHEW...', /أوف|هوف|آه|أخيرًا|الحمد|هاه|أفف|ووف/], ['HUH?!', /هاه|ماذا|ها|أه|آه/], ['MMPH!!', /مم|أم/], ['EEP!', /آ|إي|أي|هيي/], ['COUGH! COUGH!', /كح|أح/],
];
export const SCENES = [
  { title: 'Goodbye, Hana', name: 'أب على العشاء', quiet: true, characters: [['Ren', 'رين', 'male'], ['Hana', 'هانا', 'female'], ['Father', 'الأب', 'male']], lines: [L('I WATCHED REN SUFFER AFTER HE LOST HIS MOTHER.', 'speech', { voice: 'speech' }), L('I SAW HOW HARD HE WORKED ON THAT MOVIE, JUST TO SAY WHAT HE FELT.', 'speech', { voice: 'speech' }), L('HE HAS BEEN SO MUCH HAPPIER SINCE HE MET YOU. I CAN NEVER THANK YOU ENOUGH.', 'speech', { voice: 'speech' }), L('BUT STILL...', 'speech', { voice: 'speech' }), L('IF MAKING THIS NEW ONE IS GOING TO HURT HIM AGAIN...', 'speech', { voice: 'speech' }), L('BUT DAD, I CHOSE TO...', 'speech', { voice: 'speech' }), L('REN, BE QUIET!', 'speech', { voice: 'speech' })] },
  { title: 'Goodbye, Hana', name: 'الاسم وحده واللوحات', quiet: true, characters: [['Ren', 'رين', 'male'], ['Mother', 'الأم', 'female']], lines: [L('REN.', 'speech', { must: /رين/ }), L('LISTEN, REN. AS YOUR MOTHER...', 'speech'), L('HAPPY 12TH BIRTHDAY REN', 'free', { must: /ميلاد/ }), L('...CAN I ASK YOU FOR A LITTLE FAVOR?', 'speech'), L('REGISTER OF NEW MEMBERS', 'free', { must: /سجل|سجلّ/ }), L('RATTLE', 'free', { sfx: true }), L('HARUTO HOSPITAL - WARD 3', 'free', { must: /مستشفى/ })] },
  { title: 'Concrete Tigers', name: 'جملة مبتورة', characters: [], lines: [L('THIS OPERATION WILL FINISH JANG AND HIS CREW FOR GOOD.'), L('YOU NEVER GAVE UP ALL THROUGH THOSE', 'speech', { wantCut: true }), L('THERE WAS A REASON YOU KEPT DIGGING INTO THEIR CONTACTS OVERSEAS...')] },
];

export const KOREAN = [
  ['밥은 먹고 다니냐?', 'هل تأكل جيدًا على الأقل؟'], ['형, 나 이번엔 진짜 이길 수 있어.', 'أخي، هذه المرة أستطيع الفوز حقًا.', { never: /هيونغ/ }], ['오빠, 나 좀 데리러 와 줘.', 'هلّا أتيت لتقلّني؟', { never: /أوبا/ }], ['아저씨, 여기 앉아도 돼요?', 'هل أستطيع الجلوس هنا يا عم؟', { never: /أجوشي|أجاشي/ }], ['야, 너 지금 뭐라고 했냐?', 'أنت، ماذا قلت للتو؟'],
  ['폐하, 통촉하여 주시옵소서!', 'مولاي، نلتمس منك إعادة النظر!', { must: /مولاي|جلالت/ }], ['소인이 죽을죄를 지었사옵니다.', 'لقد اقترفتُ ذنبًا لا يُغتفر يا مولاي.', { never: /هذا الحقير|هذا العبد/ }], ['네 이놈! 감히 여기가 어디라고!', 'أيها الوقح! أتدري أين تقف؟!'], ['사부님, 제자가 불민하여 검을 잃었습니다.', 'معلمي، لقد فقدتُ السيف لقصوري.', { never: /هذا التلميذ|فقد التلميذ/ }], ['문주님을 뵙습니다.', 'أُحيّي رئيس الطائفة.'],
  ['팀장님, 보고서 다시 올리겠습니다.', 'سأعيد تقديم التقرير يا حضرة المدير.'], ['아 진짜, 사람 미치게 하네.', 'آه، ستُفقدني صوابي!'], ['눈치 없기는.', 'يا لقلة فطنتك.', { never: /عين/ }], ['발 없는 말이 천 리 간다더니.', 'صدق من قال إن الكلام يطير.', { never: /حصان|أقدام|قدم/ }], ['호랑이도 제 말 하면 온다더니...', 'ذكرناه فحضر…', { never: /نمر/ }],
  ['배가 아파 죽겠다. 쟤가 또 1등이야?', 'أكاد أموت غيظًا. هو الأول مجددًا؟', { never: /بطن|معدت/ }], ['손이 크시네요. 이걸 누가 다 먹어요?', 'يا لكرمك! من سيأكل كل هذا؟', { never: /يد/ }], ['내 눈에 흙이 들어가기 전엔 안 된다!', 'لن يحدث هذا ما دمتُ حيًّا!', { never: /تراب|عين/ }], ['개새끼야, 네가 그러고도 사람이냐?', 'أيها الوغد، أتعدّ نفسك إنسانًا؟'], ['꺼져. 내 눈앞에서 당장.', 'اغرب عن وجهي. حالًا.'],
  ['고마워... 네가 있어 줘서.', 'شكرًا… لأنك بجانبي.'], ['괜찮아. 울어도 돼.', 'لا بأس، ابكِ إن شئت.'], ['그날 밤, 비는 그치지 않았다.', 'في تلك الليلة، لم يتوقف المطر.', { kind: 'narration' }], ['아무도 그의 이름을 묻지 않았다.', 'لم يسأل أحد عن اسمه.', { kind: 'narration' }], ['[새로운 퀘스트가 도착했습니다.]', '[وصلت مهمة جديدة.]', { kind: 'narration', never: /كويست/ }],
  ['[경고: 마력이 부족합니다.]', '[تحذير: الطاقة السحرية غير كافية.]', { kind: 'narration' }], ['설마... 저 자가 천마란 말인가?', 'أيُعقل… أن يكون هذا هو الشيطان السماوي؟'], ['크윽... 아직이다...', 'آه… ليس بعد…', { never: /كو?يو?ك/ }], ['으아아악!', 'آآآه!', { must: /آ|ا{2,}/ }], ['흥, 누가 걱정했대?', 'همف، ومن قال إني قلقت؟'],
  ['엄마, 나 학교 가기 싫어.', 'أمي، لا أريد الذهاب إلى المدرسة.'], ['어머니, 소자 다녀오겠습니다.', 'أستودعكِ الله يا أمي، أنا ذاهب.'], ['손님, 영업 끝났습니다.', 'عذرًا، لقد أغلقنا.'], ['존댓말 안 해도 돼. 우리 동갑이잖아.', 'لا داعي للرسميات، نحن في العمر نفسه.'], ['왜 갑자기 반말이세요?', 'منذ متى رُفعت الكلفة بيننا؟', { never: /بانمال/ }],
  ['할아버지께서 어제 돌아가셨어.', 'توفي جدي أمس.', { must: /توف|رحل|مات|فارق/, never: /عاد/ }], ['김 대리, 오늘 회식 빠지면 알지?', 'كيم، إياك أن تتغيب عن عشاء الفريق الليلة.'], ['내가 이 구역의 왕이야, 알겠어?', 'أنا ملك هذه المنطقة، مفهوم؟'], ['입명부에 네 이름이 있더군.', 'رأيتُ اسمك في سجل المنتسبين.', { must: /سجل|سجلّ|قائمة|دفتر/ }], ['언니, 나 사실... 그 사람 좋아해.', 'أختي، في الحقيقة… أنا معجبة به.', { never: /أوني|أونّي/, must: /معجبة|أحبه|أحبّه/ }],
].map(([source, reference, over = {}]) => ({ source, reference, kind: 'speech', ...over }));

/** محجوبة: كُتبت قبل أي ضبط في هذه الجولة، ويُحكم عليها بالقراءة. */
export const HELD = [
  { title: 'Three Doors Down', name: 'ضمائر وجمع', characters: [['Lina', 'لينا', 'female'], ['Rosa', 'روزا', 'female'], ['Tom', 'توم', 'male']], lines: [L('Lina, Rosa, both of you stay behind me.', 'speech', { must: /ابقيا|كلتاكما|قفا|كلاكما/ }), L("Girls, you'll catch a cold out here."), L("They took her bag, so she took their car."), L("Tom, tell your sister she's braver than you."), L("Everyone who voted for me, raise your hands."), L("My parents are doctors. They never sleep.")] },
  { title: 'Northern Fist', name: 'اسم بشكلين', characters: [['Kang Jin-Hyeok', 'كانغ جين-هيوك', 'male']], lines: [L('KANG JINHYEOK HAS ENTERED THE RING.', 'narration', { must: /كانغ جين-هيوك/ }), L("JIN-HYUK! BEHIND YOU!", 'speech', { must: /جين-هيوك/ }), L("They call him Kang the Butcher."), L("MR. KANG, YOUR TAXI IS HERE.")] },
  { title: 'Corner Shop Wizards', name: 'نكتة وتلاعب', characters: [['Bo', 'بو', 'male'], ['Tess', 'تيس', 'female']], lines: [L("I'm on a seafood diet. I see food, I eat it."), L("That joke is older than your beard, Bo."), L("Why did the wizard fail history? No spell check."), L("Wow. I felt my soul leave."), L("Tip your waitress, folks!"), L("Nobody laughed because nobody loves you.")] },
  { title: 'Dockside', name: 'شتيمة ولهجة', characters: [['Reggie', 'ريجي', 'male']], lines: [L("Ain't nobody tellin' me how to run my own damn dock!"), L("Y'all better git before I lose my temper."), L("You spineless, two-faced sack of garbage."), L("Kiss my ass, officer."), L("Bloody hell, mate, that's a proper mess."), L("He's full of crap and everybody knows it.")] },
  { title: 'The Hundredth Winter', name: 'جملة على ثلاث فقاعات', characters: [], lines: [L("If the king had only listened"), L("to the one man who had nothing to gain,"), L("the city would still be standing."), L("I didn't come here"), L("to be forgiven."), L("I came so you'd remember my name.")] },
  { title: 'Unknown', name: 'منتصف العمل بلا سياق', characters: [], lines: [L("So that's the last of the seven seals."), L("He'll know we have it by morning."), L("Let him. I'm done running from my own shadow."), L("And the girl?"), L("She stays asleep. That was the deal."), L("You made a deal with that thing?!"), L("Those who bargain with it always pay twice.", 'narration')] },
];
