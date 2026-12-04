/** Reads `--name N` from the arguments: undefined when absent, exits with a message when N is not a positive integer. */
export function positiveIntArg(argv: string[], name: string): number | undefined {
  const i = argv.indexOf(name);
  if (i < 0) return undefined;
  const value = Number(argv[i + 1]);
  if (!(Number.isInteger(value) && value > 0)) {
    console.error(`${name} necesita un número entero mayor que 0.`);
    process.exit(1);
  }
  return value;
}
