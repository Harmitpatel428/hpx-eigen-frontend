import { configure } from '@testing-library/react';

// How long findBy… and waitFor wait. One second is too short for a big page while 100 files run at once.
configure({ asyncUtilTimeout: 10_000 });
