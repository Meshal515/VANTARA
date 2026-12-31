/** «المزايا الإضافية»: مفتاح لكل ميزة في سجل extras. */
import { definePrefs } from '../prefs.js';
import { EXTRAS } from '../../v35/extras/index.js';

definePrefs(EXTRAS.map((x) => ({ id: `extra.${x.id}`, group: 'extras.all', type: 'toggle', scope: 'account', fallback: x.on, title: x.title, note: x.note, words: x.words })));
