// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import "@testing-library/jest-dom";
import React from "react";
import { TextDecoder, TextEncoder } from "util";

// React Router uses the encoding APIs missing from this Jest DOM environment.
global.TextEncoder ??= TextEncoder;
global.TextDecoder ??= TextDecoder;

const originalConsoleError = console.error;
let consoleErrorSpy;

const mockLoadAnimation = jest.fn(() => ({
  destroy: jest.fn(),
}));

jest.mock("lottie-web", () => ({
  __esModule: true,
  default: {
    loadAnimation: mockLoadAnimation,
  },
  loadAnimation: mockLoadAnimation,
}));

beforeAll(() => {
  consoleErrorSpy = jest.spyOn(console, "error").mockImplementation((...args) => {
    const [first] = args || [];
    if (typeof first === "string" && first.includes("ReactDOMTestUtils.act")) {
      return;
    }
    originalConsoleError(...args);
  });
  jest.spyOn(window, "alert").mockImplementation(() => {});
});

afterAll(() => {
  consoleErrorSpy?.mockRestore();
});

afterEach(() => {
  window.alert.mockClear();
});

jest.mock("./components/Header", () => () => <div data-testid="mock-banner" />);
jest.mock("./components/Header-Loged", () => () => <div data-testid="mock-header-loged" />);
jest.mock("./components/DashboardCharts", () => ({ clients = [] }) => (
  <div data-testid="mock-dashboard">Total clientes: {clients.length}</div>
));
