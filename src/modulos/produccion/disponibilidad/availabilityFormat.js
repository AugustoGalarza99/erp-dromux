import { formatQuantity } from '../../stock/compartido/stockNumber';

export const part = (value) => formatQuantity(Number(value).toFixed(6));

export const shortageOf = (line) => Math.max(0, Number(line.required) - Number(line.free));
