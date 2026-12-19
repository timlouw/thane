#!/usr/bin/env bun

/**
 * Thane CLI entry point
 *
 * The Bun runtime check runs before any imports so that users who
 * accidentally invoke the CLI via Node.js get a clear, actionable
 * error instead of a cryptic module-resolution failure.
 */

if (typeof globalThis.Bun === 'undefined') {
  console.error(
    'Error: Thane CLI requires the Bun runtime.\n\n' +
      '  Install Bun: https://bun.sh\n' +
      '    curl -fsSL https://bun.sh/install | bash   (macOS/Linux)\n' +
      '    powershell -c "irm bun.sh/install.ps1 | iex"  (Windows)\n\n' +
      '  Then run: bun thane <command>\n',
  );
  process.exit(1);
}

const { cliMain } = await import('./cli-common.js');

cliMain().catch((err: unknown) => {
  // A failed build or check has printed its diagnostics and what failed: nothing is added to it
  if (!(err instanceof Error && err.name === 'ReportedFailure')) {
    // An error the CLI raises itself (an option it cannot read, a file that exists) is what it says, in one line.
    // Anything else is a fault in the CLI, and is printed with where it happened
    console.error(err instanceof Error && err.constructor === Error ? `CLI Error: ${err.message}` : err);
  }
  process.exit(1);
});
