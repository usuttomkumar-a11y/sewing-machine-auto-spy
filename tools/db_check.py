#!/usr/bin/env python3
"""Real database verification: applies the migration + seed to SQLite and asserts
that the integrity gates actually work. This is the evidence behind the
"verification is enforced by the database" claim."""
import sqlite3, sys, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
mig = (root / "migrations/0001_init.sql").read_text()
seed = (root / "seed/0002_seed_source_verified.sql").read_text()

db = sqlite3.connect(":memory:")
db.executescript(mig)
db.executescript(seed)
fails = []


def check(name, fn):
    try:
        fn()
        print(f"PASS  {name}")
    except AssertionError as e:
        fails.append(f"{name}: {e}")
        print(f"FAIL  {name}: {e}")
    except Exception as e:  # noqa: BLE001
        fails.append(f"{name}: unexpected {e}")
        print(f"FAIL  {name}: unexpected {type(e).__name__}: {e}")


def counts():
    got = {
        "manufacturers": db.execute("select count(*) from manufacturers").fetchone()[0],
        "models": db.execute("select count(*) from machine_models").fetchone()[0],
        "documents": db.execute("select count(*) from technical_documents").fetchone()[0],
        "timing": db.execute("select count(*) from timing_specifications").fetchone()[0],
        "errors": db.execute("select count(*) from error_codes").fetchone()[0],
    }
    assert got["manufacturers"] == 5, got
    assert got["models"] == 11, got
    assert got["documents"] == 6, got
    assert got["timing"] == 0, "seed must not invent timing values"
    assert got["errors"] == 0, "seed must not invent error codes"


check("seed row counts and zero fabricated measurements", counts)


def verified_without_value_blocked():
    try:
        db.execute(
            "insert into timing_specifications (id,model_id,system,operation,spec_value,unit,reference_point,source_url,verification_status)"
            " values ('t1','mdl-juki-dx01','hook','hook_timing',NULL,'mm','x','https://a','VERIFIED')"
        )
    except sqlite3.IntegrityError:
        return
    raise AssertionError("DB allowed a VERIFIED timing row with no value")


check("DB CHECK blocks VERIFIED timing with no measured value", verified_without_value_blocked)


def verified_without_source_blocked():
    try:
        db.execute(
            "insert into timing_specifications (id,model_id,system,operation,spec_value,unit,reference_point,source_url,verification_status)"
            " values ('t2','mdl-juki-dx01','hook','hook_timing',1.2,'mm','x',NULL,'VERIFIED')"
        )
    except sqlite3.IntegrityError:
        return
    raise AssertionError("DB allowed a VERIFIED timing row with no source URL")


check("DB CHECK blocks VERIFIED timing with no source URL", verified_without_source_blocked)


def unverified_allowed_and_hidden():
    db.execute(
        "insert into timing_specifications (id,model_id,system,operation,spec_value,unit,reference_point,source_url,verification_status)"
        " values ('t3','mdl-juki-dx01','needle','needle_bar_height',41.2,'mm','upper bushing face','https://juki.example/manual.pdf','IMPORTED')"
    )
    assert db.execute("select count(*) from v_public_timing").fetchone()[0] == 0, "public view leaked an unverified row"
    db.execute(
        "insert into timing_specifications (id,model_id,system,operation,spec_value,unit,reference_point,source_url,verification_status)"
        " values ('t4','mdl-juki-dx01','feed','feed_dog_height',1.0,'mm','bed surface','https://juki.example/manual.pdf','VERIFIED')"
    )
    assert db.execute("select count(*) from v_public_timing").fetchone()[0] == 1, "verified row missing from public view"


check("public view excludes unverified and includes verified", unverified_allowed_and_hidden)


def bad_status_rejected():
    try:
        db.execute("insert into machine_models (id,manufacturer_id,model_number,status) values ('mX','mfr-juki','X','MADE_UP')")
    except sqlite3.IntegrityError:
        return
    raise AssertionError("DB accepted an invented status value")


check("status CHECK constraint rejects invented states", bad_status_rejected)


def fk_enforced():
    db.execute("pragma foreign_keys=ON")
    try:
        db.execute("insert into machine_models (id,manufacturer_id,model_number) values ('mY','mfr-does-not-exist','Y')")
    except sqlite3.IntegrityError:
        return
    raise AssertionError("foreign key not enforced")


check("foreign keys enforced on machine_models.manufacturer_id", fk_enforced)


def duplicate_model_blocked():
    try:
        db.execute("insert into machine_models (id,manufacturer_id,model_number) values ('mZ','mfr-juki','DX-01')")
    except sqlite3.IntegrityError:
        return
    raise AssertionError("duplicate (manufacturer, model_number) accepted")


check("unique (manufacturer, model_number) enforced", duplicate_model_blocked)


def docs_are_link_only():
    rows = db.execute("select license_status, count(*) from technical_documents group by 1").fetchall()
    assert rows == [("LINK_ONLY", 6)], rows


check("every seeded document is LINK_ONLY (no mirrored PDFs)", docs_are_link_only)

print()
if fails:
    print(f"{len(fails)} CHECK(S) FAILED")
    sys.exit(1)
print("ALL DATABASE INTEGRITY CHECKS PASSED")
