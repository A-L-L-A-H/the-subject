import { createLlmRouterAtoms } from "@thesubject/client-runtime/llm-router/atoms";
import { connectionAtomRuntime } from "../connection/runtime";

export const llmRouterEnvironment = createLlmRouterAtoms(connectionAtomRuntime);
