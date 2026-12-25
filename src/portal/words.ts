import type { PortalFile } from './FileView';

export type Lang = 'en' | 'hi';
type Step = PortalFile['history'][number]['step'];
type DocState = NonNullable<PortalFile['documents']>[number]['state'];

/** 12/12/2026. A moment is shown as the day it was in India, whatever the visitor's clock says. */
export function day(at: string): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(at) ? at : new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return date.split('-').reverse().join('/');
}

/** A firm called "… Pvt. Ltd." at the end of a sentence. */
const oneDot = (sentence: string) => sentence.replace('..', '.');

/** Everything a client reads, in one place per language. Names, dates and amounts stay as the firm wrote them. */
const en = {
  finished: 'Your file is complete',
  needs: (n: number) => (n === 1 ? '1 document is needed from you' : `${n} documents are needed from you`),
  back: 'Your file has gone back a step and is being checked again',
  title: {
    ARRIVED: (date: string) => `Your file arrived on ${date}`,
    IN_REVIEW: () => 'Your documents are being checked',
    VERIFIED: () => 'Your documents are verified',
    PROCESSING: () => 'Your file is being worked on',
  },
  finishedOn: (date: string) => `Finished on ${date}.`,
  nothing: 'Nothing is needed from you.',
  willAsk: (firm: string) => `${firm} will tell you if it needs anything.`,
  sendFirst: (n: number) => `Your file can move on once ${n === 1 ? 'it is' : 'they are'} checked.`,
  notStarted: 'Work on it has not started yet.',
  next: {
    ARRIVED: 'Next: your documents are checked.',
    IN_REVIEW: 'Next: your documents are verified.',
    VERIFIED: 'Next: work on your file starts.',
    PROCESSING: 'Next: your file is complete.',
  },
  expected: (date: string) => `Expected by ${date}.`,
  late: (date: string) => `This is taking longer than planned. It was expected by ${date}.`,
  stages: (done: number) => `${done} of 5 stages finished`,
  caseId: 'Case ID',
  history: 'History',
  step: {
    RECEIVED: 'Application received', IN_REVIEW: 'Documents under review', VERIFIED: 'Documents verified',
    PROCESSING: 'Work on your file started', BACK: 'Gone back a step', COMPLETED: 'File complete',
  } as Record<Step, string>,
  documents: 'Documents',
  toSend: 'What to send',
  document: { SEND: 'Not received yet', SEND_AGAIN: 'Send this again', RECEIVED: 'Received', ACCEPTED: 'Accepted' } as Record<DocState, string>,
  sendTo: (n: number) => `Send ${n === 1 ? 'it' : 'them'} to`,
  updates: (firm: string) => `Messages from ${firm}`,
  questions: 'Questions?',

  loading: 'Loading…',
  where: 'Where is your file?',
  phone: 'Mobile number',
  phoneHint: (firm?: string) => oneDot(`The number you gave ${firm ?? 'the firm that handles your file'}.`),
  show: 'Show my file',
  noCaseId: 'Enter your Case ID.',
  noPhone: 'Enter your mobile number.',
  refused: {
    VERIFICATION_FAILED: ({ firm }) => oneDot(`These details don’t match a file${firm ? ` at ${firm}` : ''}. Check both, then try again.`),
    TOO_MANY_ATTEMPTS: ({ until, call }) => `Too many tries. ${until ? `Try again at ${until}` : 'Wait a few minutes, then try again'}${call ? `, or call ${call}` : ''}.`,
    CAPTCHA_REQUIRED: () => 'We could not check that you are a person. Try again, or switch off your ad blocker for this page.',
    OFFLINE: () => 'No connection. Check your internet, then try again.',
    OTHER: () => 'Something went wrong on our side. Try again in a moment.',
  } as Record<string, (about: { firm?: string; until?: string; call?: string | null }) => string>,
  checked: (offline: boolean, at: string) => `${offline ? 'You are offline. ' : ''}Last checked at ${at}.`,
  hidden: 'Your file is hidden again',
  hiddenWhy: 'That happens after 15 minutes. Enter your mobile number to see it.',
  close: 'Close file',
  closed: 'Your file is closed on this device.',
  another: 'Open another file',
  over: 'This file is closed',
  overWhy: (firm?: string) => `Ask ${firm ?? 'your firm'} if you have a question about it.`,
  shut: 'This page is not open right now',
  shutWhy: (firm?: string) => `Please ask ${firm ?? 'your firm'} about your file.`,
  nowhere: 'There is no page at this address',
  nowhereWhy: 'Check the link you were sent, or find your file without it.',
  find: 'Find my file',
  failed: 'This page could not load',
  failedWhy: 'Check your internet, then try again.',
  again: 'Try again',
};

const hi: typeof en = {
  finished: 'आपकी फ़ाइल पूरी हो गई है',
  needs: (n) => `आपसे ${n} दस्तावेज़ चाहिए`,
  back: 'आपकी फ़ाइल एक चरण पीछे गई है और दोबारा जाँची जा रही है',
  title: {
    ARRIVED: (date) => `आपकी फ़ाइल ${date} को मिल गई`,
    IN_REVIEW: () => 'आपके दस्तावेज़ जाँचे जा रहे हैं',
    VERIFIED: () => 'आपके दस्तावेज़ सही पाए गए',
    PROCESSING: () => 'आपकी फ़ाइल पर काम चल रहा है',
  },
  finishedOn: (date) => `${date} को पूरी हुई।`,
  nothing: 'आपको अभी कुछ नहीं करना है।',
  willAsk: (firm) => `कुछ चाहिए होगा तो ${firm} आपको बताएगा।`,
  sendFirst: (n) => `${n === 1 ? 'इसकी' : 'इनकी'} जाँच होते ही फ़ाइल आगे बढ़ेगी।`,
  notStarted: 'इस पर काम अभी शुरू नहीं हुआ है।',
  next: {
    ARRIVED: 'आगे: आपके दस्तावेज़ जाँचे जाएँगे।',
    IN_REVIEW: 'आगे: जाँच पूरी होगी।',
    VERIFIED: 'आगे: आपकी फ़ाइल पर काम शुरू होगा।',
    PROCESSING: 'आगे: आपकी फ़ाइल पूरी होगी।',
  },
  expected: (date) => `${date} तक होने की उम्मीद है।`,
  late: (date) => `इसमें सोच से ज़्यादा समय लग रहा है। ${date} तक होने की उम्मीद थी।`,
  stages: (done) => `5 में से ${done} चरण पूरे`,
  caseId: 'केस आईडी',
  history: 'अब तक',
  step: {
    RECEIVED: 'आवेदन मिला', IN_REVIEW: 'दस्तावेज़ों की जाँच शुरू', VERIFIED: 'दस्तावेज़ सही पाए गए',
    PROCESSING: 'फ़ाइल पर काम शुरू', BACK: 'एक चरण पीछे गई', COMPLETED: 'फ़ाइल पूरी',
  },
  documents: 'दस्तावेज़',
  toSend: 'क्या भेजना है',
  document: { SEND: 'अभी नहीं मिला', SEND_AGAIN: 'यह दोबारा भेजें', RECEIVED: 'मिल गया', ACCEPTED: 'सही पाया गया' },
  sendTo: () => 'यहाँ भेजें:',
  updates: (firm) => `${firm} के संदेश`,
  questions: 'कोई सवाल?',

  loading: 'खुल रहा है…',
  where: 'आपकी फ़ाइल कहाँ तक पहुँची?',
  phone: 'मोबाइल नंबर',
  phoneHint: (firm) => `वही नंबर जो आपने ${firm ?? 'अपनी फ़ाइल देखने वाली फ़र्म'} को दिया था।`,
  show: 'मेरी फ़ाइल दिखाएँ',
  noCaseId: 'अपनी केस आईडी लिखें।',
  noPhone: 'अपना मोबाइल नंबर लिखें।',
  refused: {
    VERIFICATION_FAILED: ({ firm }) => `${firm ? `${firm} में ` : ''}इस जानकारी से कोई फ़ाइल नहीं मिली। दोनों जाँचकर फिर कोशिश करें।`,
    TOO_MANY_ATTEMPTS: ({ until, call }) => `बहुत बार कोशिश हो चुकी है। ${until ? `${until} पर` : 'कुछ मिनट बाद'} फिर कोशिश करें${call ? `, या ${call} पर फ़ोन करें` : ''}।`,
    CAPTCHA_REQUIRED: () => 'हम यह नहीं जाँच पाए कि आप एक व्यक्ति हैं। फिर कोशिश करें, या इस पेज के लिए ऐड ब्लॉकर बंद करें।',
    OFFLINE: () => 'इंटरनेट नहीं चल रहा। कनेक्शन देखकर फिर कोशिश करें।',
    OTHER: () => 'हमारी तरफ़ कुछ गड़बड़ हुई। थोड़ी देर में फिर कोशिश करें।',
  },
  checked: (offline, at) => `${offline ? 'आप ऑफ़लाइन हैं। ' : ''}आख़िरी बार ${at} पर देखा गया।`,
  hidden: 'आपकी फ़ाइल फिर छिपा दी गई है',
  hiddenWhy: 'ऐसा 15 मिनट बाद होता है। देखने के लिए अपना मोबाइल नंबर लिखें।',
  close: 'फ़ाइल बंद करें',
  closed: 'आपकी फ़ाइल इस फ़ोन या कंप्यूटर पर बंद हो गई है।',
  another: 'दूसरी फ़ाइल खोलें',
  over: 'यह फ़ाइल बंद हो चुकी है',
  overWhy: (firm) => `कोई सवाल हो तो ${firm ?? 'अपनी फ़र्म'} से पूछें।`,
  shut: 'यह पेज अभी खुला नहीं है',
  shutWhy: (firm) => `अपनी फ़ाइल के बारे में ${firm ?? 'अपनी फ़र्म'} से पूछें।`,
  nowhere: 'इस पते पर कोई पेज नहीं है',
  nowhereWhy: 'आपको भेजा गया लिंक फिर से देखें, या उसके बिना अपनी फ़ाइल ढूँढें।',
  find: 'मेरी फ़ाइल ढूँढें',
  failed: 'यह पेज खुल नहीं पाया',
  failedWhy: 'इंटरनेट देखकर फिर कोशिश करें।',
  again: 'फिर कोशिश करें',
};

export const words = { en, hi };

export function lead(lang: Lang, firm: string, { state, needed, late, expected, history }: PortalFile): { title: string; lines: string[] } {
  const say = words[lang];
  if (state === 'COMPLETED') {
    const end = history.findLast(({ step }) => step === 'COMPLETED');
    return { title: say.finished, lines: [end && say.finishedOn(day(end.at)), needed === 0 && say.nothing].filter((line) => typeof line === 'string') };
  }
  const now = state === 'BACK' ? 'IN_REVIEW' : state;
  const arrived = history.find(({ step }) => step === 'RECEIVED');
  const where = state === 'BACK' ? say.back : say.title[now](arrived ? day(arrived.at) : '');
  const when = !expected ? '' : late ? say.late(day(expected)) : say.expected(day(expected));
  return {
    title: needed ? say.needs(needed) : where,
    lines: [
      needed ? say.sendFirst(needed) : needed === null ? say.willAsk(firm) : say.nothing,
      [needed && state === 'BACK' && `${where}.`, state === 'ARRIVED' && !needed && say.notStarted, !late && say.next[now], when].filter(Boolean).join(' '),
    ],
  };
}
