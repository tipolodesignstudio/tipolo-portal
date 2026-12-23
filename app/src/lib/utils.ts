import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

/* Sizes kept in JavaScript are written for a 16px base, like Tailwind's. rem() turns one
   into CSS that grows with the portal's size; uiScale() converts what the mouse measures. */
export const rem = (px: number) => `${px / 16}rem`;
export const uiScale = () => parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
