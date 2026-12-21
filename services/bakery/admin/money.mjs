// Parse the displayed USD string exactly, without floating-point rounding.
export function dollarsToCents(value) {
  const match = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) throw Error("Invalid price");
  const cents =
    Number(match[1]) * 100 + Number((match[2] || "").padEnd(2, "0"));
  if (cents < 1 || cents > 2147483647) throw Error("Invalid price");
  return cents;
}
