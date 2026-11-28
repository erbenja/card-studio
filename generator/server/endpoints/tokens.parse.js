import { readJson } from '../http.js';
import { tokensInText } from '../../src/domain/token.js';
// The tokens a card's rules text creates, as token cards: {text} → [{name, type, pt, tokenColor, oracle, phrase}].
export default { method: 'POST', path: '/api/tokens/parse', handler: async ({ req }) => tokensInText(String((await readJson(req)).text || '').slice(0, 20000)) };
