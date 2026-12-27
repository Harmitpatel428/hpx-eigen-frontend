import type { Lang } from './words';

/** What a client reads who opens the upload link from a letter. */
const en = {
  title: (doc: string) => `Please send your ${doc}`,
  why: 'It is needed to continue with your file.',
  until: (date: string) => `This link works until ${date}.`,
  label: 'Your file', choose: 'Choose a file', drop: ' or drop it here', rules: 'PDF, JPG or PNG, up to 5 MB', other: 'Choose another',
  send: (firm: string) => `Send to ${firm}`, sending: 'Sending…', checking: 'Checking the file…',
  sent: 'Your document has arrived', sentWhy: (firm: string) => `${firm} will check it and tell you if it needs anything else.`, close: 'You can close this page.',
  received: 'Received',
  already: 'This document has already arrived', alreadyWhy: (firm: string) => `${firm} has it. There is nothing more to send here.`,
  expired: 'This link has expired', over: 'This link no longer works', askNew: (firm: string) => `Use the link in the newest email from ${firm}, or ask for a new one.`,
  unknown: 'This link does not work', unknownWhy: 'Open it again from the email, or ask your firm for a new one.',
  unavailable: 'Documents cannot be sent here right now', unavailableWhy: (firm: string) => `Nothing is wrong on your side. Ask ${firm} how to send it.`,
  noFile: 'Choose your file first.', wrongType: 'This kind of file cannot be sent here. Choose a PDF, JPG or PNG.', tooLarge: (mb: string) => `This file is ${mb} MB. The limit is 5 MB.`,
  offline: 'No connection. Your file is still chosen. Check your internet, then send it again.',
  refused: 'This file did not pass the safety check', refusedWhy: (firm: string) => `Ask ${firm} for a new link, then send a different file.`,
  later: 'The safety check is not answering. Your file is still chosen. Wait a moment, then send it again.',
  tooMany: 'Too many tries. Your file is still chosen. Wait an hour, then send it again.', failed: 'Something went wrong on our side. Try again in a moment.',
};
const hi: typeof en = {
  title: (doc) => `कृपया यह दस्तावेज़ भेजें: ${doc}`,
  why: 'आपकी फ़ाइल आगे बढ़ाने के लिए यह ज़रूरी है।',
  until: (date) => `यह लिंक ${date} तक चलेगा।`,
  label: 'आपकी फ़ाइल', choose: 'फ़ाइल चुनें', drop: ' या यहाँ छोड़ें', rules: 'PDF, JPG या PNG, 5 MB तक', other: 'दूसरी चुनें',
  send: (firm) => `${firm} को भेजें`, sending: 'भेजा जा रहा है…', checking: 'फ़ाइल जाँची जा रही है…',
  sent: 'आपका दस्तावेज़ मिल गया', sentWhy: (firm) => `${firm} इसे जाँचेगा और कुछ और चाहिए होगा तो आपको बताएगा।`, close: 'आप यह पेज बंद कर सकते हैं।',
  received: 'मिल गया',
  already: 'यह दस्तावेज़ पहले ही मिल चुका है', alreadyWhy: (firm) => `यह ${firm} के पास है। यहाँ और कुछ नहीं भेजना है।`,
  expired: 'इस लिंक का समय पूरा हो गया है', over: 'यह लिंक अब नहीं चलता', askNew: (firm) => `${firm} के सबसे नए ईमेल का लिंक खोलें, या नया लिंक माँगें।`,
  unknown: 'यह लिंक नहीं चलता', unknownWhy: 'इसे ईमेल से फिर खोलें, या अपनी फ़र्म से नया लिंक माँगें।',
  unavailable: 'अभी यहाँ दस्तावेज़ नहीं भेजे जा सकते', unavailableWhy: (firm) => `आपकी तरफ़ सब ठीक है। ${firm} से पूछें कि इसे कैसे भेजें।`,
  noFile: 'पहले अपनी फ़ाइल चुनें।', wrongType: 'इस तरह की फ़ाइल यहाँ नहीं भेजी जा सकती। PDF, JPG या PNG चुनें।', tooLarge: (mb) => `यह फ़ाइल ${mb} MB की है। सीमा 5 MB है।`,
  offline: 'इंटरनेट नहीं चल रहा। आपकी फ़ाइल चुनी हुई है। कनेक्शन देखकर फिर भेजें।',
  refused: 'यह फ़ाइल सुरक्षा जाँच में पास नहीं हुई', refusedWhy: (firm) => `${firm} से नया लिंक माँगें, फिर दूसरी फ़ाइल भेजें।`,
  later: 'सुरक्षा जाँच अभी जवाब नहीं दे रही। आपकी फ़ाइल चुनी हुई है। थोड़ी देर में फिर भेजें।',
  tooMany: 'बहुत बार कोशिश हुई। आपकी फ़ाइल चुनी हुई है। एक घंटे बाद फिर भेजें।', failed: 'हमारी तरफ़ कुछ गड़बड़ हुई। थोड़ी देर में फिर कोशिश करें।',
};
export const uploadWords: Record<Lang, typeof en> = { en, hi };
