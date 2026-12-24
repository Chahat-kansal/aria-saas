/** 'Member' is what a row gets when nobody gave a name. It is not one, so a real name replaces it. */
export const isUnnamed = (name: string | null | undefined): boolean => !name?.trim() || name.trim() === 'Member'
