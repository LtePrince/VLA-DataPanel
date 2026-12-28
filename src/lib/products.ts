export type Product = { id: string; name: string };

export const products: readonly Product[] = [
  { id: "P001", name: "午餐肉" },
  { id: "P002", name: "牛肉粥" },
  { id: "P003", name: "汤米线" },
  { id: "P004", name: "面巾纸" },
];

export function isProduct(value: unknown): value is Product {
  return (
    !!value &&
    typeof value === "object" &&
    "id" in value &&
    typeof value.id === "string" &&
    "name" in value &&
    typeof value.name === "string" &&
    !!value.name.trim()
  );
}
