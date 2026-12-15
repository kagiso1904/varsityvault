import { randomUUID } from "node:crypto";
import { accountInvitationMessage } from "./account-email.js";
import { findPersonIdentityMatches, isEmailLike } from "./identity.js";
import { emailDeliveryReady, sendAccountEmail } from "./mailer.js";
import { audit, passwordHash, token } from "./security.js";
import { validateDirectoryFields } from "./validation.js";

function fail(code) {
  throw Object.assign(
    new Error("First administrator setup could not proceed."),
    { code },
  );
}

async function configuredSchool(db, value) {
  if (!value) return null;
  let school;
  try {
    school = JSON.parse(value);
    validateDirectoryFields({
      SCHOOL_NAME: school.name,
      EMIS_NUMBER: school.emis,
      CITY_NAME: school.city,
      PROVINCE_NAME: school.province,
    });
  } catch {
    fail("INVALID_FIRST_ADMIN_SCHOOL");
  }
  const schools = await db.list("SCHOOLS", { EMIS_NUMBER: school.emis });
  if (schools.length > 1) fail("AMBIGUOUS_FIRST_ADMIN_SCHOOL");
  if (schools.length) return schools[0].SCHOOL_ID;

  const provinces = await db.list("PROVINCES", {
    PROVINCE_NAME: school.province,
  });
  if (provinces.length !== 1) fail("UNKNOWN_FIRST_ADMIN_PROVINCE");
  const PROVINCE_ID = provinces[0].PROVINCE_ID;
  const cities = await db.list("CITIES", {
    CITY_NAME: school.city,
    PROVINCE_ID,
  });
  if (cities.length > 1) fail("AMBIGUOUS_FIRST_ADMIN_CITY");
  const city =
    cities[0] ||
    (await db.insert("CITIES", { CITY_NAME: school.city, PROVINCE_ID }));
  const created = await db.insert("SCHOOLS", {
    SCHOOL_NAME: school.name,
    EMIS_NUMBER: school.emis,
    CITY_ID: city.CITY_ID,
    PROVINCE_ID,
  });
  return created.SCHOOL_ID;
}

export async function inviteFirstAdministrator(
  store,
  sendEmail = sendAccountEmail,
) {
  const username = process.env.FIRST_ADMIN_EMAIL?.trim().toLowerCase();
  if (!username) return false;
  if (username.length > 100 || !isEmailLike(username))
    fail("INVALID_FIRST_ADMIN_EMAIL");
  if (sendEmail === sendAccountEmail && !emailDeliveryReady())
    fail("FIRST_ADMIN_EMAIL_TRANSPORT_UNAVAILABLE");

  const invitation = await store.tx(async (db) => {
    if (await db.count("security.Audit", { EVENT: "admin.bootstrap.created" }))
      return null;
    if (await db.count("ITADMINS")) return null;
    if (
      (await db.list("security.Accounts", { USERNAME: username })).length ||
      findPersonIdentityMatches(await db.list("PERSONS"), username).length
    )
      fail("FIRST_ADMIN_EMAIL_ALREADY_ASSIGNED");

    const schoolId = await configuredSchool(db, process.env.FIRST_ADMIN_SCHOOL);
    const { PERSON_ID: personId } = await db.insert("PERSONS", {
      PERSON_TYPE: "A",
      FIRST_NAME: "System",
      LAST_NAME: "Administrator",
      EMAIL: username,
      USERNAME: username,
    });
    await db.insert("ITADMINS", { PERSON_ID: personId, SCHOOL_ID: schoolId });
    await db.insert("security.Accounts", {
      ACCOUNT_ID: randomUUID(),
      PERSON_ID: personId,
      USERNAME: username,
      PASSWORD_HASH: await passwordHash(token()),
      DISABLED: 0,
    });
    await audit(db, personId, "admin.bootstrap.created", {});
    return {
      personId,
      message: await accountInvitationMessage(db, personId, username),
    };
  });

  if (!invitation) return false;
  await sendEmail(invitation.message);
  await store.tx((db) =>
    audit(db, invitation.personId, "admin.bootstrap.invitation_sent", {}),
  );
  return true;
}
