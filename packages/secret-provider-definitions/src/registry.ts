import { makeSecretProviderDefinitionRegistry } from "@thesubject/secret-provider-core/shared/definition";
import * as OnePassword from "@thesubject/secret-provider-onepassword/shared/definition";

export const builtInSecretProviderDefinitions = makeSecretProviderDefinitionRegistry([
  OnePassword.definition,
]);
