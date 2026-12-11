extern crate std;

use ed25519_dalek::{Signer, SigningKey};
use std::rc::Rc;

use risc0_interface::VerifierError;
use soroban_sdk::{
    String, TryFromVal, Val, symbol_short,
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    xdr::{self, WriteXdr},
};

use super::*;
use crate::policy::TESTNET;

const NOW: u64 = 1_800_000_000;
const WINDOW: u64 = NOW / SECONDS_PER_DAY;
const IMAGE: [u8; 32] = [9; 32];

#[contract]
struct OracleDouble;

#[contractimpl]
impl OracleDouble {
    pub fn set_price(env: Env, price: PriceData) {
        env.storage()
            .instance()
            .set(&symbol_short!("price"), &price);
    }

    pub fn lastprice(env: Env, _asset: Asset) -> Option<PriceData> {
        env.storage().instance().get(&symbol_short!("price"))
    }
}

#[contract]
struct VerifierDouble;

#[contractimpl]
impl VerifierDouble {
    pub fn verify(
        env: Env,
        seal: Bytes,
        image_id: BytesN<32>,
        journal: BytesN<32>,
    ) -> Result<(), VerifierError> {
        let mut expected = Bytes::from_slice(&env, &IMAGE);
        expected.extend_from_array(&journal.to_array());
        expected.extend_from_array(&[0u8; 196]);
        if image_id.to_array() == IMAGE && seal == expected {
            Ok(())
        } else {
            Err(VerifierError::InvalidProof)
        }
    }
}

struct Fixture {
    env: Env,
    account: Address,
    config: Config,
    rules: PolicyRules,
    recipient: Address,
}

impl Fixture {
    fn new(funds: i128) -> Self {
        Self::with_signer(funds, None)
    }

    fn with_signer(funds: i128, signing_key: Option<&SigningKey>) -> Self {
        let env = Env::default();
        env.ledger().set_timestamp(NOW);
        let network = env
            .crypto()
            .sha256(&Bytes::from_slice(&env, TESTNET_PASSPHRASE));
        env.ledger().set_network_id(network.to_array());
        env.mock_all_auths_allowing_non_root_auth();
        let owner = Address::generate(&env);
        let config = Config {
            allowed_asset: env
                .register_stellar_asset_contract_v2(owner.clone())
                .address(),
            owner,
            agent: signing_key.map_or_else(
                || Address::generate(&env),
                |key| register_account(&env, key),
            ),
            oracle: env.register(OracleDouble, ()),
            verifier: env.register(VerifierDouble, ()),
            image_id: BytesN::from_array(&env, &IMAGE),
            paused: false,
            agent_revoked: false,
        };
        let recipient = Address::generate(&env);
        let rules = PolicyRules {
            daily_limit: 50,
            allowed_recipients: soroban_sdk::vec![&env, recipient.clone()],
            oracle_asset: Asset::Other(symbol_short!("XLM")),
            reference_price: 1000,
            max_price_drop_bps: 1000,
            max_oracle_age: 300,
            allowed_clock_skew: 5,
            active: true,
        };
        let account = match std::env::var_os("LEASH_ACCOUNT_TEST_WASM") {
            Some(path) => {
                let wasm = std::fs::read(path).expect("cannot read LEASH_ACCOUNT_TEST_WASM");
                env.register(wasm.as_slice(), (config.clone(), rules.clone()))
            }
            None => env.register(LeashAccount, (config.clone(), rules.clone())),
        };
        OracleDoubleClient::new(&env, &config.oracle).set_price(&PriceData {
            price: 900,
            timestamp: NOW,
        });
        if funds > 0 {
            token::StellarAssetClient::new(&env, &config.allowed_asset).mint(&account, &funds);
        }
        env.set_auths(&[]);
        Self {
            env,
            account,
            config,
            rules,
            recipient,
        }
    }

    fn client(&self) -> LeashAccountClient<'_> {
        LeashAccountClient::new(&self.env, &self.account)
    }

    fn call(&self, value: i128, nonce: u128, id: &str) -> (PaymentIntent, X402Challenge) {
        let intent = PaymentIntent {
            agent: self.config.agent.clone(),
            recipient: self.recipient.clone(),
            asset: self.config.allowed_asset.clone(),
            amount: value,
            policy_version: self.client().active_policy().version,
            nonce,
            deadline: self.env.ledger().timestamp() + 60,
        };
        let challenge = X402Challenge {
            network: String::from_str(&self.env, TESTNET),
            scheme: String::from_str(&self.env, "exact"),
            asset: intent.asset.to_string(),
            amount: String::from_str(&self.env, &alloc::format!("{value}")),
            pay_to: intent.recipient.to_string(),
            resource: String::from_str(&self.env, "https://example.test/feed"),
            identifier: String::from_str(&self.env, id),
            expiration: self.env.ledger().timestamp() + 90,
        };
        (intent, challenge)
    }

    fn proof(
        &self,
        intent: &PaymentIntent,
        challenge: &X402Challenge,
        spent: u128,
    ) -> (Bytes, Bytes) {
        let active = self.client().active_policy();
        let policy = core_policy::Policy {
            version: active.version,
            network_id: core_policy::network_id(TESTNET),
            smart_account: address_bytes(&self.account).unwrap(),
            agent: address_bytes(&intent.agent).unwrap(),
            allowed_asset: address_bytes(&intent.asset).unwrap(),
            allowed_recipients: alloc::vec![address_bytes(&self.recipient).unwrap()],
            daily_limit: active.rules.daily_limit as u128,
            reference_price: active.rules.reference_price,
            max_price_drop_bps: active.rules.max_price_drop_bps,
            max_oracle_age: active.rules.max_oracle_age,
            allowed_clock_skew: active.rules.allowed_clock_skew,
        };
        let challenge = canonical_challenge(challenge).unwrap();
        let mut canonical_intent = core_policy::PaymentIntent {
            domain_separator: core_policy::domain_separator(),
            network_id: policy.network_id,
            smart_account: policy.smart_account,
            agent: policy.agent,
            asset: policy.allowed_asset,
            recipient: address_bytes(&intent.recipient).unwrap(),
            amount: intent.amount as u128,
            x402_challenge_hash: core_policy::x402_challenge_hash(&challenge).unwrap(),
            policy_hash: core_policy::policy_hash(&policy).unwrap(),
            policy_version: intent.policy_version,
            spending_window: self.env.ledger().timestamp() / SECONDS_PER_DAY,
            nonce: intent.nonce,
            deadline: intent.deadline,
            action_hash: [0; 32],
        };
        canonical_intent.action_hash = core_policy::action_hash(&canonical_intent);
        let price = ReflectorClient::new(&self.env, &self.config.oracle)
            .lastprice(&active.rules.oracle_asset)
            .unwrap();
        let journal = core_policy::evaluate(&core_policy::PolicyInput {
            intent: canonical_intent,
            policy,
            challenge,
            oracle: core_policy::OracleSnapshot {
                price: price.price,
                timestamp: price.timestamp,
            },
            ledger_timestamp: self.env.ledger().timestamp(),
            spent_before: spent,
            expected_nonce: intent.nonce,
        })
        .unwrap();
        let mut seal = Bytes::from_slice(&self.env, &IMAGE);
        seal.extend_from_array(&journal.digest());
        seal.extend_from_array(&[0; 196]);
        (Bytes::from_slice(&self.env, &journal.encode()), seal)
    }

    fn request_id(&self, challenge: &X402Challenge) -> BytesN<32> {
        self.env
            .crypto()
            .sha256(&challenge.identifier.to_bytes())
            .into()
    }

    fn payment_auth<'a>(
        &'a self,
        intent: &PaymentIntent,
        challenge: &X402Challenge,
        journal: &Bytes,
    ) -> MockAuthInvoke<'a> {
        let hash: BytesN<32> = self.env.crypto().sha256(journal).into();
        MockAuthInvoke {
            contract: &self.account,
            fn_name: "execute_payment",
            args: (self.request_id(challenge), intent.clone(), hash).into_val(&self.env),
            sub_invokes: &[],
        }
    }
}

#[test]
fn settles_at_the_limit_and_rejects_replay_and_stale_spending() {
    let f = Fixture::new(60);
    let client = f.client();
    let (intent, challenge) = f.call(25, 1, "first");
    let (journal, seal) = f.proof(&intent, &challenge, 0);
    let auth = f.payment_auth(&intent, &challenge, &journal);
    let record = client
        .mock_auths(&[MockAuth {
            address: &f.config.agent,
            invoke: &auth,
        }])
        .execute_payment(&intent, &challenge, &journal, &seal);
    assert_eq!(f.env.auths().len(), 1);
    assert_eq!(f.env.auths()[0].0, f.config.agent);
    assert_eq!(record.amount, 25);
    assert_eq!(client.request(&f.request_id(&challenge)), Some(record));
    assert_eq!(client.spending(&f.config.agent, &WINDOW), 25);
    assert!(client.nonce_used(&f.config.agent, &1));
    let token = token::TokenClient::new(&f.env, &f.config.allowed_asset);
    assert_eq!(token.balance(&f.recipient), 25);
    assert_eq!(token.balance(&f.account), 35);
    assert_eq!(
        client
            .mock_all_auths()
            .try_execute_payment(&intent, &challenge, &journal, &seal),
        Err(Ok(Error::NonceUsed))
    );

    let (same_request, same_challenge) = f.call(25, 2, "first");
    let (stale_journal, stale_seal) = f.proof(&same_request, &same_challenge, 0);
    assert_eq!(
        client.mock_all_auths().try_execute_payment(
            &same_request,
            &same_challenge,
            &stale_journal,
            &stale_seal
        ),
        Err(Ok(Error::RequestProcessed))
    );

    let (second, second_challenge) = f.call(25, 2, "second");
    let (stale_journal, stale_seal) = f.proof(&second, &second_challenge, 0);
    assert_eq!(
        client.mock_all_auths().try_execute_payment(
            &second,
            &second_challenge,
            &stale_journal,
            &stale_seal
        ),
        Err(Ok(Error::InvalidJournal))
    );
    let (current_journal, current_seal) = f.proof(&second, &second_challenge, 25);
    client.mock_all_auths().execute_payment(
        &second,
        &second_challenge,
        &current_journal,
        &current_seal,
    );
    assert_eq!(client.spending(&f.config.agent, &WINDOW), 50);

    let (third, third_challenge) = f.call(1, 3, "third");
    assert_eq!(
        client.mock_all_auths().try_execute_payment(
            &third,
            &third_challenge,
            &current_journal,
            &current_seal
        ),
        Err(Ok(Error::LimitExceeded))
    );
    assert!(!client.nonce_used(&f.config.agent, &3));
    assert_eq!(token.balance(&f.recipient), 50);
}

#[test]
fn failure_to_transfer_rolls_back_request_nonce_and_spending() {
    let f = Fixture::new(0);
    let client = f.client();
    let (intent, challenge) = f.call(25, 1, "first");
    let (journal, seal) = f.proof(&intent, &challenge, 0);
    assert_eq!(
        client
            .mock_all_auths()
            .try_execute_payment(&intent, &challenge, &journal, &seal),
        Err(Ok(Error::TransferFailed))
    );
    assert_eq!(client.request(&f.request_id(&challenge)), None);
    assert_eq!(client.spending(&f.config.agent, &WINDOW), 0);
    assert!(!client.nonce_used(&f.config.agent, &1));

    token::StellarAssetClient::new(&f.env, &f.config.allowed_asset)
        .mock_all_auths()
        .mint(&f.account, &25);
    client
        .mock_all_auths()
        .execute_payment(&intent, &challenge, &journal, &seal);
    assert!(client.nonce_used(&f.config.agent, &1));
}

#[test]
fn rejects_journal_proof_challenge_and_oracle_changes() {
    let f = Fixture::new(50);
    let client = f.client();
    let (intent, challenge) = f.call(25, 1, "first");
    let (journal, seal) = f.proof(&intent, &challenge, 0);
    let assert_rejected = |challenge, journal, seal, error| {
        assert_eq!(
            client
                .mock_all_auths()
                .try_execute_payment(&intent, challenge, journal, seal),
            Err(Ok(error))
        );
    };
    let mut bad_journal = journal.clone();
    bad_journal.set(0, 0);
    assert_rejected(&challenge, &bad_journal, &seal, Error::InvalidJournal);

    let mut bad_seal = seal.clone();
    bad_seal.set(33, !bad_seal.get(33).unwrap());
    assert_rejected(&challenge, &journal, &bad_seal, Error::InvalidProof);

    let mut foreign_challenge = challenge.clone();
    foreign_challenge.pay_to = Address::generate(&f.env).to_string();
    assert_rejected(&foreign_challenge, &journal, &seal, Error::InvalidChallenge);

    let mut expired = challenge.clone();
    expired.expiration = NOW;
    assert_rejected(&expired, &journal, &seal, Error::Expired);

    let oracle = OracleDoubleClient::new(&f.env, &f.config.oracle);
    oracle.set_price(&PriceData {
        price: 900,
        timestamp: NOW - 301,
    });
    assert_rejected(&challenge, &journal, &seal, Error::StaleOracle);
    oracle.set_price(&PriceData {
        price: 900,
        timestamp: NOW + 6,
    });
    assert_rejected(&challenge, &journal, &seal, Error::FutureOracle);
    oracle.set_price(&PriceData {
        price: 899,
        timestamp: NOW,
    });
    assert_rejected(&challenge, &journal, &seal, Error::PriceDropExceeded);
    oracle.set_price(&PriceData {
        price: 901,
        timestamp: NOW,
    });
    assert_rejected(&challenge, &journal, &seal, Error::InvalidJournal);
    assert!(!client.nonce_used(&f.config.agent, &1));
    assert_eq!(client.spending(&f.config.agent, &WINDOW), 0);
}

#[test]
fn enforces_owner_and_agent_auth_and_invalidates_old_policies() {
    let f = Fixture::new(50);
    let client = f.client();
    let (intent, challenge) = f.call(25, 1, "first");
    let (journal, seal) = f.proof(&intent, &challenge, 0);
    let auth = f.payment_auth(&intent, &challenge, &journal);
    assert!(
        client
            .mock_auths(&[MockAuth {
                address: &f.config.owner,
                invoke: &auth
            }])
            .try_execute_payment(&intent, &challenge, &journal, &seal)
            .is_err()
    );
    let mut updated = intent.clone();
    updated.amount = 24;
    assert!(
        client
            .mock_auths(&[MockAuth {
                address: &intent.agent,
                invoke: &auth
            }])
            .try_execute_payment(&updated, &challenge, &journal, &seal)
            .is_err()
    );

    let owner_invoke = MockAuthInvoke {
        contract: &f.account,
        fn_name: "set_paused",
        args: (true,).into_val(&f.env),
        sub_invokes: &[],
    };
    assert!(
        client
            .mock_auths(&[MockAuth {
                address: &intent.agent,
                invoke: &owner_invoke
            }])
            .try_set_paused(&true)
            .is_err()
    );
    client
        .mock_auths(&[MockAuth {
            address: &f.config.owner,
            invoke: &owner_invoke,
        }])
        .set_paused(&true);
    assert_eq!(
        client
            .mock_all_auths()
            .try_execute_payment(&intent, &challenge, &journal, &seal),
        Err(Ok(Error::Paused))
    );
    client.mock_all_auths().set_paused(&false);
    assert_eq!(client.mock_all_auths().set_policy(&f.rules).version, 2);
    assert_eq!(
        client
            .mock_all_auths()
            .try_execute_payment(&intent, &challenge, &journal, &seal),
        Err(Ok(Error::PolicyVersionMismatch))
    );
    client.mock_all_auths().revoke_agent();
    assert_eq!(
        client
            .mock_all_auths()
            .try_execute_payment(&intent, &challenge, &journal, &seal),
        Err(Ok(Error::AgentRevoked))
    );
    let next_agent = Address::generate(&f.env);
    assert_eq!(
        client.mock_all_auths().set_agent(&next_agent).agent,
        next_agent
    );
    assert_eq!(
        client
            .mock_all_auths()
            .try_execute_payment(&intent, &challenge, &journal, &seal),
        Err(Ok(Error::Unauthorized))
    );
    assert_eq!(
        client.mock_all_auths().try_set_agent(&intent.agent),
        Err(Ok(Error::AgentRevoked))
    );
}

fn register_account(env: &Env, key: &SigningKey) -> Address {
    let account = xdr::AccountId(xdr::PublicKey::PublicKeyTypeEd25519(xdr::Uint256(
        key.verifying_key().to_bytes(),
    )));
    let ledger_key = xdr::LedgerKey::Account(xdr::LedgerKeyAccount {
        account_id: account.clone(),
    });
    let entry = xdr::LedgerEntry {
        last_modified_ledger_seq: 0,
        data: xdr::LedgerEntryData::Account(xdr::AccountEntry {
            account_id: account.clone(),
            balance: 100_000_000,
            seq_num: xdr::SequenceNumber(1),
            num_sub_entries: 0,
            inflation_dest: None,
            flags: 0,
            home_domain: Default::default(),
            thresholds: xdr::Thresholds([1; 4]),
            signers: Default::default(),
            ext: xdr::AccountEntryExt::V0,
        }),
        ext: xdr::LedgerEntryExt::V0,
    };
    env.host()
        .add_ledger_entry(&Rc::new(ledger_key), &Rc::new(entry), None)
        .unwrap();
    Address::try_from_val(env, &xdr::ScVal::Address(xdr::ScAddress::Account(account))).unwrap()
}

#[contracttype]
struct AccountSignature {
    public_key: BytesN<32>,
    signature: BytesN<64>,
}

fn sign_authorization(
    f: &Fixture,
    invoke: &MockAuthInvoke<'_>,
    signer: &SigningKey,
) -> xdr::SorobanAuthorizationEntry {
    let mut entry = xdr::SorobanAuthorizationEntry::from(MockAuth {
        address: &f.config.agent,
        invoke,
    });
    let xdr::SorobanCredentials::Address(credentials) = &mut entry.credentials else {
        panic!("expected address credentials");
    };
    let preimage =
        xdr::HashIdPreimage::SorobanAuthorization(xdr::HashIdPreimageSorobanAuthorization {
            network_id: xdr::Hash(f.env.ledger().network_id().to_array()),
            nonce: credentials.nonce,
            signature_expiration_ledger: credentials.signature_expiration_ledger,
            invocation: entry.root_invocation.clone(),
        });
    let payload = f.env.crypto().sha256(&Bytes::from_slice(
        &f.env,
        &preimage.to_xdr(xdr::Limits::none()).unwrap(),
    ));
    let signature = AccountSignature {
        public_key: BytesN::from_array(&f.env, &signer.verifying_key().to_bytes()),
        signature: BytesN::from_array(&f.env, &signer.sign(&payload.to_array()).to_bytes()),
    };
    let signatures: soroban_sdk::Vec<Val> = soroban_sdk::vec![&f.env, signature.into_val(&f.env)];
    credentials.signature = signatures.into();
    entry
}

#[test]
fn verifies_a_real_stellar_account_signature_bound_to_the_payment() {
    let key = SigningKey::from_bytes(&[7; 32]);
    let f = Fixture::with_signer(50, Some(&key));
    let (intent, challenge) = f.call(25, 1, "signed");
    let (journal, seal) = f.proof(&intent, &challenge, 0);
    let invoke = f.payment_auth(&intent, &challenge, &journal);
    let client = f.client();

    let wrong_key = SigningKey::from_bytes(&[6; 32]);
    let wrong_auth = sign_authorization(&f, &invoke, &wrong_key);
    assert!(
        client
            .set_auths(&[wrong_auth])
            .try_execute_payment(&intent, &challenge, &journal, &seal)
            .is_err()
    );

    let auth = sign_authorization(&f, &invoke, &key);
    let mut changed = intent.clone();
    changed.amount = 24;
    assert!(
        client
            .set_auths(core::slice::from_ref(&auth))
            .try_execute_payment(&changed, &challenge, &journal, &seal)
            .is_err()
    );
    let record = client
        .set_auths(&[auth])
        .execute_payment(&intent, &challenge, &journal, &seal);
    assert_eq!(record.amount, 25);
}

#[test]
fn only_the_owner_can_withdraw() {
    let f = Fixture::new(50);
    let client = f.client();
    let invoke = MockAuthInvoke {
        contract: &f.account,
        fn_name: "withdraw",
        args: (10_i128,).into_val(&f.env),
        sub_invokes: &[],
    };
    assert!(
        client
            .mock_auths(&[MockAuth {
                address: &f.config.agent,
                invoke: &invoke
            }])
            .try_withdraw(&10)
            .is_err()
    );
    client
        .mock_auths(&[MockAuth {
            address: &f.config.owner,
            invoke: &invoke,
        }])
        .withdraw(&10);
    let token = token::TokenClient::new(&f.env, &f.config.allowed_asset);
    assert_eq!(token.balance(&f.config.owner), 10);
    assert_eq!(token.balance(&f.account), 40);
}
