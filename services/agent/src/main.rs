use std::{borrow::Cow, error::Error, fs::File, io};

use leash_agent::{
    POLICY_GUEST_ELF, POLICY_GUEST_ID, demo_input, execute_policy, execute_policy_with_guest,
};
use leash_policy_core::PolicyInput;
use risc0_zkvm::{InnerReceipt, ProverOpts, compute_image_id, sha::Digestible};
use serde::Serialize;

const HELP: &str = "Usage: leash-agent [image-id | demo-input | prove [--input PATH|-] [--stark]]";
const GROTH16_SELECTOR: [u8; 4] = [0xe7, 0x1e, 0x66, 0x20];
const GROTH16_PROOF_LEN: usize = 256;
const MAX_INPUT_BYTES: usize = 65_536;
const MAX_GUEST_BYTES: u64 = 4 * 1024 * 1024;

fn read_guest() -> Result<Cow<'static, [u8]>, Box<dyn Error>> {
    use io::Read as _;
    let Some(path) = std::env::var_os("LEASH_GUEST_BIN") else {
        return Ok(Cow::Borrowed(POLICY_GUEST_ELF));
    };
    let mut guest = Vec::new();
    File::open(path)?
        .take(MAX_GUEST_BYTES + 1)
        .read_to_end(&mut guest)?;
    if guest.len() as u64 > MAX_GUEST_BYTES {
        return Err("guest binary exceeds 4 MiB".into());
    }
    Ok(Cow::Owned(guest))
}

#[derive(Serialize)]
struct Evidence {
    kind: &'static str,
    image_id: String,
    journal: String,
    journal_digest: String,
    seal: Option<String>,
}

fn read_input(path: Option<&str>) -> Result<PolicyInput, Box<dyn Error>> {
    use io::Read as _;
    let Some(path) = path else {
        return Ok(demo_input());
    };
    let reader: Box<dyn io::Read> = if path == "-" {
        Box::new(io::stdin().lock())
    } else {
        Box::new(File::open(path)?)
    };
    let mut data = Vec::new();
    reader
        .take((MAX_INPUT_BYTES + 1) as u64)
        .read_to_end(&mut data)?;
    if data.len() > MAX_INPUT_BYTES {
        return Err("prover input exceeds 64 KiB".into());
    }
    Ok(serde_json::from_slice(&data)?)
}

fn prove(args: &[String]) -> Result<(), Box<dyn Error>> {
    let mut stark = false;
    let mut path = None;
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--stark" if !stark => stark = true,
            "--input" if path.is_none() => {
                path = Some(args.next().ok_or("--input requires PATH or -")?.as_str());
            }
            _ => return Err(HELP.into()),
        }
    }

    let opts = if stark {
        ProverOpts::composite()
    } else {
        ProverOpts::groth16()
    };
    if opts.dev_mode() && !stark {
        return Err("Groth16 requires RISC0_DEV_MODE=0".into());
    }
    if !stark && !cfg!(target_arch = "x86_64") {
        return Err("local Groth16 wrapping requires an x86_64 runner with Docker".into());
    }

    let input = read_input(path)?;
    let guest = read_guest()?;
    let image_id = compute_image_id(&guest)?;
    let report = execute_policy_with_guest(&input, &opts, &guest)?;
    let (kind, seal) = match &report.receipt.inner {
        InnerReceipt::Groth16(groth16) if !stark => {
            if groth16.seal.len() != GROTH16_PROOF_LEN {
                return Err("unexpected RISC Zero Groth16 proof length".into());
            }
            let selector = &groth16.verifier_parameters.as_bytes()[..4];
            if selector != GROTH16_SELECTOR {
                return Err(
                    "Groth16 selector does not match Leash's RISC Zero 3.1 verifier".into(),
                );
            }
            let seal = [selector, groth16.seal.as_slice()].concat();
            ("groth16", Some(hex::encode(seal)))
        }
        InnerReceipt::Composite(_) if stark => ("stark", None),
        InnerReceipt::Fake(_) if stark && opts.dev_mode() => ("development", None),
        _ => return Err("prover returned an unexpected receipt type".into()),
    };

    let evidence = Evidence {
        kind,
        image_id: hex::encode(image_id.as_bytes()),
        journal: hex::encode(&report.receipt.journal.bytes),
        journal_digest: hex::encode(report.receipt.journal.digest().as_bytes()),
        seal,
    };
    println!("{}", serde_json::to_string(&evidence)?);
    Ok(())
}

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("image-id") if args.len() == 1 => {
            println!(
                "{}",
                hex::encode(compute_image_id(&read_guest()?)?.as_bytes())
            );
        }
        Some("demo-input") if args.len() == 1 => {
            println!("{}", serde_json::to_string(&demo_input())?);
        }
        Some("prove") => return prove(&args[1..]),
        Some("--help" | "-h") if args.len() == 1 => println!("{HELP}"),
        None => {
            let dev_mode = ProverOpts::default().dev_mode();
            let report = execute_policy(&demo_input())?;

            if dev_mode {
                println!("mode=development (execution only; NOT a cryptographic proof)");
            } else {
                println!(
                    "mode=local-proving (STARK receipt; not Groth16; not on-chain authorization)"
                );
            }
            println!("IMAGE_ID_WORDS={POLICY_GUEST_ID:08x?}");
            println!("journal_len={}", report.receipt.journal.bytes.len());
            println!("journal={:?}", report.receipt.journal.bytes);
            println!("decoded={:?}", report.journal);
        }
        _ => return Err(HELP.into()),
    }
    Ok(())
}
