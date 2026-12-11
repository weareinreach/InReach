import { describe, expect, it, vi } from 'vitest'

const verifyMock = vi.fn()
vi.mock('aws-jwt-verify', () => ({
	CognitoJwtVerifier: { create: vi.fn(() => ({ verify: verifyMock })) },
}))
vi.mock('@weareinreach/env', () => ({
	getEnv: vi.fn((key: string) => `test-${key}`),
}))

const { AccessTokenSchema, decodeCognitoAccessJwt, decodeCognitoIdJwt, IdTokenSchema } =
	await import('./cognitoJwt')

/**
 * Regression coverage for a real production incident: Cognito's `sub` claim is a unique identifier, not a
 * guaranteed RFC 4122-compliant UUID - AWS never promises the variant nibble is one of 8/9/a/b. When `zod`
 * was upgraded from 3.25.76 to 4.4.3 (615356d6), `.uuid()` became RFC 4122-strict, which silently broke login
 * for any account whose `sub` didn't happen to satisfy that constraint. Two real, independently created
 * accounts - fully registered, email-verified, and confirmed/active in both Cognito and our own database -
 * failed every login attempt with a generic "incorrect username or password" error because of this, even
 * immediately after a successful password reset. The actual cause was only found by decoding the error a
 * curl-based login attempt returned and testing the exact `sub` value against both zod versions directly.
 * `z.guid()` validates the same shape without the RFC 4122 constraint, and this file exists so a future
 * dependency bump or hand-edit can't reintroduce this silently - it would need to break one of these
 * assertions first.
 */
describe('Cognito token schema - sub claim validation', () => {
	// Real `sub` from a working, fully-confirmed Cognito account that could authenticate fine but was
	// rejected by our own validation - variant nibble is '3', not one of the RFC 4122-required 8/9/a/b.
	const nonCompliantSub = 'c4a8a4d8-0051-7008-3961-2cd6fc137686'
	// Real `sub` from another working account, whose variant nibble ('9') happens to satisfy RFC 4122 -
	// included so the "accepts" assertions aren't just trivially true for every string.
	const compliantSub = 'b6184717-a297-47b8-9ce4-4064d9385fa1'

	const baseIdClaims = {
		email_verified: true,
		iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_06XOmcvrs',
		'custom:id': 'user_01M2NSWZ2XVCHCCS3NB0T4KAQF',
		'cognito:username': 'smwangy05@gmail.com',
		aud: 'clientid',
		token_use: 'id' as const,
		auth_time: 1,
		exp: 1,
		iat: 1,
		jti: 'jti',
		email: 'smwangy05@gmail.com',
	}
	const baseAccessClaims = {
		iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_06XOmcvrs',
		client_id: 'clientid',
		token_use: 'access' as const,
		scope: 'aws.cognito.signin.user.admin',
		auth_time: 1,
		exp: 1,
		iat: 1,
		jti: 'jti',
		username: 'smwangy05@gmail.com',
	}

	it('accepts an ID token whose sub is a real Cognito value that is not RFC 4122-compliant', () => {
		const result = IdTokenSchema.safeParse({ ...baseIdClaims, sub: nonCompliantSub })
		expect(result.success).toBe(true)
	})

	it('accepts an ID token whose sub is RFC 4122-compliant too', () => {
		const result = IdTokenSchema.safeParse({ ...baseIdClaims, sub: compliantSub })
		expect(result.success).toBe(true)
	})

	it('accepts an access token with the same non-RFC-4122-compliant sub', () => {
		const result = AccessTokenSchema.safeParse({ ...baseAccessClaims, sub: nonCompliantSub })
		expect(result.success).toBe(true)
	})

	it('still rejects a garbage sub, so this stays a real check and not a no-op', () => {
		const result = IdTokenSchema.safeParse({ ...baseIdClaims, sub: 'not-a-uuid-at-all' })
		expect(result.success).toBe(false)
	})

	it('still rejects an empty sub', () => {
		const result = IdTokenSchema.safeParse({ ...baseIdClaims, sub: '' })
		expect(result.success).toBe(false)
	})
})

/**
 * DecodeCognitoIdJwt/decodeCognitoAccessJwt are the functions production code actually calls
 * (packages/auth/next-auth/auth-options.ts, packages/auth/lib/cognitoClient.ts) - the schema tests above only
 * cover AccessTokenSchema/IdTokenSchema directly, never this glue code that threads a real verified token's
 * claims through them. Only CognitoJwtVerifier's own `.verify()` call is mocked here (the real cryptographic
 * signature/expiry check is Cognito's own library's job, not this codebase's); everything after that - which
 * schema gets used, and that the verified data actually comes back out - is real.
 */
describe('decodeCognitoIdJwt / decodeCognitoAccessJwt', () => {
	const idClaims = {
		sub: 'c4a8a4d8-0051-7008-3961-2cd6fc137686',
		email_verified: true,
		iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_06XOmcvrs',
		'custom:id': 'user_01M2NSWZ2XVCHCCS3NB0T4KAQF',
		'cognito:username': 'smwangy05@gmail.com',
		aud: 'clientid',
		token_use: 'id' as const,
		auth_time: 1,
		exp: 1,
		iat: 1,
		jti: 'jti',
		email: 'smwangy05@gmail.com',
	}
	const accessClaims = {
		sub: 'c4a8a4d8-0051-7008-3961-2cd6fc137686',
		iss: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_06XOmcvrs',
		client_id: 'clientid',
		token_use: 'access' as const,
		scope: 'aws.cognito.signin.user.admin',
		auth_time: 1,
		exp: 1,
		iat: 1,
		jti: 'jti',
		username: 'smwangy05@gmail.com',
	}

	it("decodeCognitoIdJwt returns the verified token's claims parsed through IdTokenSchema", async () => {
		verifyMock.mockResolvedValueOnce(idClaims)

		const result = await decodeCognitoIdJwt('some.jwt.token')

		expect(result).toMatchObject(idClaims)
	})

	it("decodeCognitoAccessJwt returns the verified token's claims parsed through AccessTokenSchema", async () => {
		verifyMock.mockResolvedValueOnce(accessClaims)

		const result = await decodeCognitoAccessJwt('some.jwt.token')

		expect(result).toMatchObject(accessClaims)
	})

	it('decodeCognitoIdJwt rejects when the verified claims fail schema validation, instead of silently returning raw claims', async () => {
		verifyMock.mockResolvedValueOnce({ ...idClaims, sub: 'not-a-uuid-at-all' })

		await expect(decodeCognitoIdJwt('some.jwt.token')).rejects.toThrow()
	})

	it("decodeCognitoAccessJwt rejects a verified token whose claims don't match AccessTokenSchema's shape", async () => {
		// Missing required access-token fields (e.g. client_id, scope) - simulates verify() handing back an
		// ID token's claims to the access-token decode path, which the schema layer alone can't catch since
		// verify() itself is mocked here.
		verifyMock.mockResolvedValueOnce(idClaims)

		await expect(decodeCognitoAccessJwt('some.jwt.token')).rejects.toThrow()
	})
})
