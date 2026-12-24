import type { PortalFile } from './FileView';

export type Lang = 'en' | 'hi';
type Step = PortalFile['history'][number]['step'];
type DocState = NonNullable<PortalFile['documents']>[number]['state'];

/** 12/12/2026. A moment is shown as the day it was in India, whatever the visitor's clock says. */
export function day(at: string): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(at) ? at : new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  return date.split('-').reverse().join('/');
}

/** Everything a client reads, in one place per language. Names, dates and amounts stay as the firm wrote them. */
const en = {
  finished: 'Your file is complete',
  needs: (firm: string, n: number) => `${firm} needs ${n} document${n === 1 ? '' : 's'} from you`,
  back: 'Your file has gone back a step and is being checked again',
  title: {
    ARRIVED: (_: string, date: string) => `Your file arrived on ${date}`,
    IN_REVIEW: (firm: string) => `${firm} is checking your documents`,
    VERIFIED: () => 'Your documents are verified',
    PROCESSING: (firm: string) => `${firm} is working on your file`,
  },
  finishedOn: (date: string) => `Finished on ${date}.`,
  nothing: 'Nothing is needed from you.',
  willAsk: (firm: string) => `${firm} will tell you if it needs anything.`,
  sendFirst: 'Your file can move on once they are checked.',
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
  sendTo: (n: number, where: string) => `Send ${n === 1 ? 'it' : 'them'} to ${where}.`,
  updates: (firm: string) => `Messages from ${firm}`,
  questions: 'Questions?',
};

const hi: typeof en = {
  finished: 'आपकी फ़ाइल पूरी हो गई है',
  needs: (firm, n) => `${firm} को आपसे ${n} दस्तावेज़ चाहिए`,
  back: 'आपकी फ़ाइल एक चरण पीछे गई है और दोबारा जाँची जा रही है',
  title: {
    ARRIVED: (_, date) => `आपकी फ़ाइल ${date} को मिल गई`,
    IN_REVIEW: (firm) => `${firm} आपके दस्तावेज़ जाँच रहा है`,
    VERIFIED: () => 'आपके दस्तावेज़ सही पाए गए',
    PROCESSING: (firm) => `${firm} आपकी फ़ाइल पर काम कर रहा है`,
  },
  finishedOn: (date) => `${date} को पूरी हुई।`,
  nothing: 'आपको अभी कुछ नहीं करना है।',
  willAsk: (firm) => `कुछ चाहिए होगा तो ${firm} आपको बताएगा।`,
  sendFirst: 'इनकी जाँच होते ही फ़ाइल आगे बढ़ेगी।',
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
  sendTo: (_, where) => `यहाँ भेजें: ${where}`,
  updates: (firm) => `${firm} के संदेश`,
  questions: 'कोई सवाल?',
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
  const where = state === 'BACK' ? say.back : say.title[now](firm, arrived ? day(arrived.at) : '');
  const when = !expected ? '' : late ? say.late(day(expected)) : say.expected(day(expected));
  return {
    title: needed ? say.needs(firm, needed) : where,
    lines: [
      needed ? say.sendFirst : needed === null ? say.willAsk(firm) : say.nothing,
      [needed && state === 'BACK' && `${where}.`, state === 'ARRIVED' && !needed && say.notStarted, !late && say.next[now], when].filter(Boolean).join(' '),
    ],
  };
}
