import { useState, Dispatch, SetStateAction } from "react";

export interface Setter<T> {
  value: T;
  set: Dispatch<SetStateAction<T>>;
}

export default function useSetter<T>(defaultValue: T): Setter<T> {
  const [value, set] = useState<T>(defaultValue);

  return {
    value,
    set,
  };
}
