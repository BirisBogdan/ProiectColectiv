import { dormDataSource } from "@/features/dorm/lib/data-source";
import * as mockAccount from "./mock/account";
import * as mockConsents from "./mock/consents";
import * as account from "./queries/account";
import * as consents from "./queries/consents";

// Where the consent and account pages (TODO-65) get their data. They follow the same
// NEXT_PUBLIC_DORM_DATA_SOURCE as the dorm pages, because they are about the same session.

export interface CoreBackend {
  getConsentStatus(): Promise<consents.ConsentStatus | null>;
  acceptConsent(
    version: string,
  ): Promise<consents.ConsentResult<{ acceptedAt: string }, consents.AcceptConsentError>>;
  deleteMyAccount(): Promise<account.AccountResult<null, account.DeleteAccountError>>;
}

const mockBackend: CoreBackend = {
  getConsentStatus: () => mockConsents.getConsentStatus(),
  acceptConsent: (version) => mockConsents.acceptConsent(version),
  deleteMyAccount: () => mockAccount.deleteMyAccount(),
};

const supabaseBackend: CoreBackend = {
  getConsentStatus: () => consents.getConsentStatus(),
  acceptConsent: (version) => consents.acceptConsent(version),
  deleteMyAccount: () => account.deleteMyAccount(),
};

export const { getConsentStatus, acceptConsent, deleteMyAccount } =
  dormDataSource() === "supabase" ? supabaseBackend : mockBackend;
