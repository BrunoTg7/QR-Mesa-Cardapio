// Matchers do jest-dom estendendo o expect do vitest (toBeInTheDocument etc.)
// e o cleanup explícito: sem `globals: true` o auto-cleanup do testing-library
// não se registra, e cada teste herdaria o DOM renderido pelo anterior.
import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach(cleanup);
