declare const brand: unique symbol;

/**
 * A nominal type: a `T` that only this package's constructors produce, so a key of one kind
 * cannot be passed where another is expected, and raw bytes cannot stand in for a key.
 */
export type Branded<T, Name extends string> = T & { readonly [brand]: Name };
