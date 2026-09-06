export type SignUpFormValues = {
  email: string;
  password: string;
  name: string;
};

/**
 * TanStack Form hands `onSubmit` the raw input values: Standard Schema
 * transformations such as the validator's `trim()` are validated against but
 * never written back to form state. Normalize the name here so a padded entry
 * like " Ada " is not stored with its surrounding whitespace.
 */
export function buildSignUpPayload(values: SignUpFormValues) {
  return {
    email: values.email,
    password: values.password,
    name: values.name.trim(),
  };
}
