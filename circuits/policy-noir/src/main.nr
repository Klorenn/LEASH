fn assert_journal_u64(journal: [u8; 410], start: u32, value: u64) {
    let mut decoded: u64 = 0;
    for index in 0..8 {
        decoded = decoded * 256 + journal[start + 7 - index] as u64;
    }
    assert(decoded == value);
}

fn main(
    amount: pub u64,
    spent_before: pub u64,
    daily_limit: pub u64,
    timestamp: pub u64,
    expires_at: pub u64,
    deadline: pub u64,
    quote_time: pub u64,
    max_age: pub u64,
    price: pub u64,
    reference_price: pub u64,
    maximum_drop_bps: pub u16,
    recipient: pub [u8; 32],
    approved_provider: pub [u8; 32],
    journal: [u8; 410],
) -> pub [Field; 14] {
    assert(journal[0] == 1);
    assert(journal[1] == 0);
    assert_journal_u64(journal, 198, amount);
    assert_journal_u64(journal, 294, spent_before);
    assert_journal_u64(journal, 310, price);
    assert_journal_u64(journal, 326, reference_price);
    assert_journal_u64(journal, 342, quote_time);
    assert_journal_u64(journal, 370, deadline);
    for index in 0..8 {
        assert(journal[206 + index] == 0);
        assert(journal[302 + index] == 0);
        assert(journal[318 + index] == 0);
        assert(journal[334 + index] == 0);
    }
    assert(journal[350] as u16 + 256 * journal[351] as u16 == maximum_drop_bps);
    assert(journal[352] == 0);
    assert(journal[353] == 0);
    assert(amount > 0);
    assert(spent_before <= daily_limit);
    assert(amount <= daily_limit - spent_before);
    assert(timestamp < expires_at);
    assert(timestamp <= deadline);
    assert(deadline <= expires_at);
    assert(quote_time <= timestamp);
    assert(timestamp - quote_time <= max_age);
    assert(price > 0);
    assert(reference_price > 0);
    assert(maximum_drop_bps <= 10_000);
    assert(price <= 1_000_000_000_000_000);
    assert(reference_price <= 1_000_000_000_000_000);
    assert(price * 10_000 >= reference_price * (10_000 - maximum_drop_bps as u64));
    for index in 0..32 {
        assert(recipient[index] == approved_provider[index]);
        assert(journal[166 + index] == recipient[index]);
    }
    // 13 full 31-byte chunks, then seven bytes padded on the right.
    // Each chunk is below the BN254 field modulus.
    let mut padded = [0; 434];
    for index in 0..410 {
        padded[index] = journal[index];
    }
    let mut packed = [0; 14];
    for chunk in 0..14 {
        for index in 0..31 {
            packed[chunk] = packed[chunk] * 256 + padded[chunk * 31 + index] as Field;
        }
    }
    packed
}
