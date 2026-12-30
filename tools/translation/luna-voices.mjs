/**
 * امتحان ثبات الصوت: فصل قصير لكل عمل، صفحته الأولى وحدها ثم الباقيتان معًا (كدفعات متوازية). كل النصوص
 * تأتي من الكاشف «speech» عمدًا. الصوت المنتظر: ‏speech أو thought أو وسم (lord، memory، whisper، shout…).
 * أصلية كُتبت له، ولا جملة منها في التوجيه. `quiet`: عمل هادئ، ينتظر ألا يتغير خطه أبدًا.
 */
const l = (by, voice, source) => ({ by, voice, source });
export const VOICE_EXAM = [
  { title: 'The Tea House at Dawn', quiet: false, characters: [['Gwak Cheon', 'غواك تشيون', 'male'], ['Baek Mujin', 'بايك موجين', 'male'], ['Baek Yeon', 'بايك يون', 'female']], pages: [
    [l('Gwak Cheon', 'lord', 'YOU CAME ALONE, BAEK MUJIN. HOW VERY LIKE YOUR FATHER.'), l('Baek Mujin', 'speech', 'WHERE IS MY SISTER, GWAK CHEON?'), l('Gwak Cheon', 'lord', 'SIT. THE TEA IS STILL WARM.'), l('Baek Mujin', 'thought', 'HE IS NOT AFRAID OF ME. NOT EVEN A LITTLE.'), l('Baek Mujin', 'thought', 'SO THE TEA IS POISONED. OR HE WANTS ME TO THINK SO.'), l('Gwak Cheon', 'lord', 'YOU THINK TOO LOUDLY, CHILD.')],
    [l('Baek Mujin', 'memory', 'MY MOTHER WAS THE KINDEST SWORD THIS MOUNTAIN EVER KNEW.'), l('Baek Mujin', 'memory', 'SHE TAUGHT ME THAT A BLADE...'), l('Baek Mujin', 'memory', '...IS ONLY AS HONEST AS THE HAND THAT HOLDS IT.'), l('Baek Mujin', 'speech', 'YEON, STAY BEHIND ME.'), l('Baek Yeon', 'whisper', 'BROTHER... SHH... DO NOT DRINK ANYTHING.'), l('Gwak Cheon', 'lord', 'YOUR MOTHER TOLD ME THE SAME THING ONCE, BAEK MUJIN.')],
    [l('Gwak Cheon', 'lord', 'THE WEATHER IS TURNING, YOUNG BAEK. SHALL WE BEGIN?'), l('Baek Mujin', 'thought', 'THREE GUARDS BEHIND THE SCREEN. ONE MORE ABOVE THE BEAM.'), l('Baek Mujin', 'shout', 'I HAVE HAD ENOUGH OF YOUR GAMES, GWAK CHEON!! WHERE IS SHE?!'), l('Gwak Cheon', 'lord', 'GOOD. ANGER SUITS YOUR FAMILY.'), l('Baek Mujin', 'thought', 'BREATHE. HE WANTS ME ANGRY.')],
  ] },
  { title: 'Room 304', quiet: true, characters: [['Yuta', 'يوتا', 'male'], ['Father', 'الأب', 'male'], ['Mother', 'الأم', 'female']], pages: [
    [l('Father', 'speech', 'YUTA WOULD NOT GET OUT OF THE CAR.'), l('Mother', 'speech', 'I SEE.'), l('Father', 'speech', 'HE SAYS THE HOSPITAL SMELLS LIKE THE DENTIST.'), l('Mother', 'speech', 'IT DOES, A LITTLE.'), l('Father', 'speech', 'I BROUGHT THE CAMERA. SINCE YOU ASKED.'), l('Mother', 'speech', 'THEN FILM THE WINDOW. NOT ME.')],
    [l('Mother', 'speech', 'WHY DID HE NOT COME? WHY?!'), l('Father', 'speech', 'HE IS NINE YEARS OLD.'), l('Mother', 'thought', 'NINE. HE WAS SO SMALL IN THE BLUE BLANKET.'), l('Father', 'speech', 'I WILL TRY AGAIN TOMORROW.')],
    [l('Yuta', 'speech', 'MOM... I AM SORRY...'), l('Mother', 'speech', 'COME HERE. CLOSER.'), l('Yuta', 'speech', 'DOES IT HURT?'), l('Mother', 'speech', 'NOT TODAY.')],
  ] },
  { title: 'Dungeon Accountant', quiet: false, characters: [['Evan', 'إيفان', 'male'], ['Mira', 'ميرا', 'female'], ['The Hollow King', 'الملك الأجوف', 'male']], pages: [
    [l('Mira', 'speech', 'EVAN, IS THAT... A THRONE?'), l('The Hollow King', 'inhuman', 'WE SMELL WARM BLOOD. WE SMELL COINS.'), l('Evan', 'thought', 'IT TALKS. OF COURSE IT TALKS.'), l('Evan', 'speech', 'WE ARE JUST PASSING THROUGH, HOLLOW KING.'), l('The Hollow King', 'inhuman', 'NOTHING PASSES THROUGH US, LITTLE EVAN.'), l('Mira', 'speech', 'IT KNOWS YOUR NAME?')],
    [l('The Hollow King', 'inhuman', 'YOU CARRY A LEDGER, EVAN. READ US OUR DEBTS.'), l('Evan', 'speech', 'FINE. ITEM ONE: ONE CASTLE, UNPAID.'), l('Evan', 'thought', 'KEEP IT TALKING. MIRA NEEDS THIRTY SECONDS.'), l('', 'system', '[TIME REMAINING: 00:30]')],
    [l('The Hollow King', 'inhuman', 'YOUR VOICE SHAKES, LITTLE EVAN.'), l('Mira', 'shout', 'EVAN!! NOW!! RUN!!'), l('The Hollow King', 'inhuman', 'STAY. WE WERE ENJOYING THE NUMBERS.'), l('Evan', 'thought', 'NEVER AGAIN. I AM GOING BACK TO TAXES.')],
  ] },
];
