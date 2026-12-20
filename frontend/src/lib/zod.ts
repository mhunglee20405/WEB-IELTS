import { z } from "zod";

// Production CSP disallows eval. Skip Zod's Function probe as well as code generation.
z.config({ jitless: true });

export { z };
