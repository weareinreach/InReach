import { Container, Flex, Group, Modal, Stack, Text, UnstyledButton, useMantineTheme } from '@mantine/core'
import { useDisclosure } from '@mantine/hooks'
import Image from 'next/image'
import { type NextRouter, useRouter } from 'next/router'
import { useTranslation } from 'next-i18next/pages'
import { useCallback } from 'react'

import { navbarEvent } from '@weareinreach/analytics/events'
import { type OrgUnpublishedReason } from '@weareinreach/db/enums'
import InReachLogo from '~ui/assets/inreach.svg'
import { Button } from '~ui/components/core/Button'
import { Link } from '~ui/components/core/Link'
import { MobileNav } from '~ui/components/core/MobileNav'
import { UnpublishReasonPopover } from '~ui/components/core/UnpublishReasonPopover'
import { UserMenu } from '~ui/components/core/UserMenu'
import { useCustomVariant } from '~ui/hooks/useCustomVariant'
import { useEditMode } from '~ui/hooks/useEditMode'
import { useNewNotification } from '~ui/hooks/useNewNotification'
import { useRevalidatePage } from '~ui/hooks/useRevalidatePage'
import { Icon } from '~ui/icon'
import { trpc as api } from '~ui/lib/trpcClient'

import classes from './Navbar.module.css'

const EditModeBar = () => {
	const theme = useMantineTheme()
	const variant = useCustomVariant()
	const apiUtils = api.useUtils()
	const { unsaved, saveEvent } = useEditMode()
	const { t } = useTranslation('common')
	const [deleteConfirmOpen, deleteConfirmHandler] = useDisclosure(false)
	const router = useRouter<
		'/org/[slug]/edit' | '/org/[slug]/[orgLocationId]/edit' | '/org/[slug]/remote/edit'
	>()
	const { orgLocationId, slug, orgServiceId } = router.query
	const revalidatePage = useRevalidatePage()
	// This bar's actions target a single org/location/service record, keyed off whichever route
	// param is present. `/org/[slug]/remote/edit` has none of those - it lists services across the
	// whole org - so there's no correct record for Save/Reverify/Publish/Delete to act on here.
	// Keep the bar visible (so edit mode is still visually obvious) but disable those actions.
	const isRemoteServicesRoute = router.pathname === '/org/[slug]/remote/edit'
	const apiQuery = (() => {
		switch (true) {
			case typeof orgServiceId === 'string': {
				return { orgServiceId, orgLocationId: undefined, slug: undefined }
			}
			case typeof orgLocationId === 'string': {
				return { orgLocationId, orgServiceId: undefined, slug: undefined }
			}
			default: {
				return { slug: slug as string, orgLocationId: undefined, orgServiceId: undefined }
			}
		}
	})()

	const { data } = api.component.EditModeBar.useQuery(apiQuery, {
		enabled: !isRemoteServicesRoute && (typeof orgLocationId === 'string' || typeof slug === 'string'),
	})
	const reverifyNotification = useNewNotification({
		displayText: 'Organization reverification date has been updated.',
		icon: 'success',
	})
	const reverify = api.component.EditModeBarReverify.useMutation({
		onSuccess: () => {
			apiUtils.organization.invalidate()
			apiUtils.component.EditModeBar.invalidate()
			revalidatePage({ path: router.asPath.replace('/edit', '') })
			reverifyNotification()
		},
	})
	const publishedNotification = useNewNotification({
		displayText: `Published status has been set to: ${!data?.published}`,
		icon: 'success',
	})
	// Distinct from publishedNotification - this fires when only the unpublished reason changes (the org
	// stays unpublished throughout), so "Published status has been set to..." would be actively wrong here.
	const statusUpdatedNotification = useNewNotification({
		displayText: 'Unpublished reason has been updated.',
		icon: 'success',
	})
	const publish = api.component.EditModeBarPublish.useMutation({
		onSuccess: () => {
			apiUtils.location.invalidate()
			apiUtils.organization.invalidate()
			apiUtils.component.EditModeBar.invalidate()
			revalidatePage({ path: router.asPath.replace('/edit', '') })
			publishedNotification()
		},
	})
	const deletedNotification = useNewNotification({
		displayText: `Deleted status has been set to: ${!data?.deleted}`,
		icon: 'success',
	})
	const updateDeleted = api.component.EditModeBarDelete.useMutation({
		onSuccess: () => {
			apiUtils.organization.invalidate()
			apiUtils.component.EditModeBar.invalidate()
			revalidatePage({ path: router.asPath.replace('/edit', '') })
			deletedNotification()
		},
	})
	const getExitEditPathname = useCallback((): NextRouter['pathname'] => {
		switch (router.pathname) {
			case '/org/[slug]/edit': {
				return '/org/[slug]'
			}
			case '/org/[slug]/[orgLocationId]/edit': {
				return '/org/[slug]/[orgLocationId]'
			}
			case '/org/[slug]/remote/edit': {
				return '/org/[slug]/remote'
			}
			default: {
				return router.pathname
			}
		}
	}, [router.pathname])

	const handleExitEditMode = useCallback(() => {
		router.replace({ pathname: getExitEditPathname(), query: router.query })
	}, [getExitEditPathname, router])

	const handleReverify = useCallback(() => {
		slug && reverify.mutate({ slug })
	}, [reverify, slug])

	const handlePublishToggle = useCallback(
		() => publish.mutate({ ...apiQuery, published: !data?.published }),
		[publish, apiQuery, data?.published]
	)
	// Restoring isn't destructive, so only the delete direction needs confirmation.
	const handleDeleteToggle = useCallback(() => {
		if (data?.deleted) {
			updateDeleted.mutate({ ...apiQuery, deleted: false })
			return
		}
		deleteConfirmHandler.open()
	}, [data?.deleted, updateDeleted, apiQuery, deleteConfirmHandler])
	const handleConfirmedDelete = useCallback(() => {
		updateDeleted.mutate({ ...apiQuery, deleted: true })
		deleteConfirmHandler.close()
	}, [updateDeleted, apiQuery, deleteConfirmHandler])
	const deleteConfirmKey = (() => {
		switch (true) {
			case typeof orgServiceId === 'string': {
				return 'confirm-modal.delete-service'
			}
			case typeof orgLocationId === 'string': {
				return 'confirm-modal.delete-location'
			}
			default: {
				return 'confirm-modal.delete-organization'
			}
		}
	})()

	return (
		<Group justify='space-between' wrap='nowrap' className={classes.editBar}>
			<UnstyledButton className={classes.editBarButtonText} onClick={handleExitEditMode}>
				<Group wrap='nowrap' gap={8}>
					<Icon icon='carbon:arrow-left' height={20} />
					{t('exit.edit-mode')}
				</Group>
			</UnstyledButton>
			<Group wrap='nowrap'>
				<UnstyledButton
					disabled={!unsaved.state || isRemoteServicesRoute}
					className={classes.editBarButtonText}
					onClick={saveEvent.save}
				>
					<Group wrap='nowrap' gap={8}>
						<Icon
							icon='mdi:content-save'
							height={20}
							color={!unsaved.state ? theme.other.colors.primary.allyGreen : undefined}
						/>
						{t('words.save-changes')}
					</Group>
				</UnstyledButton>
				{slug && !orgLocationId && (
					<UnstyledButton
						disabled={isRemoteServicesRoute}
						className={classes.editBarButtonText}
						onClick={handleReverify}
					>
						<Group wrap='nowrap' gap={8}>
							<Icon icon='carbon:checkmark-filled' color={theme.other.colors.primary.allyGreen} height={20} />
							{t('words.reverify')}
						</Group>
					</UnstyledButton>
				)}
				{/* Unpublishing an Organization requires a reason (see
				docs/DataPortal/Organizations/README.md), so that direction opens the same
				popover the Organizations table uses instead of firing instantly. Publishing - and
				either direction for OrgLocation/OrgService, which don't have this field - stays exactly
				the instant toggle it's always been. */}
				{apiQuery.slug && data?.published ? (
					<UnpublishReasonPopover
						slug={apiQuery.slug}
						currentReason={
							(data as { unpublishedReason?: OrgUnpublishedReason | null } | undefined)?.unpublishedReason
						}
						onSuccess={() => {
							apiUtils.location.invalidate()
							apiUtils.organization.invalidate()
							apiUtils.component.EditModeBar.invalidate()
							// The mutation always writes a new InternalNote (typed or auto-generated fallback
							// text) - without this, a previously-opened notes drawer for this org keeps
							// showing its stale cache.
							apiUtils.internalNote.getAllForRecord.invalidate()
							revalidatePage({ path: router.asPath.replace('/edit', '') })
							publishedNotification()
						}}
					>
						<UnstyledButton disabled={isRemoteServicesRoute} className={classes.editBarButtonText}>
							<Group wrap='nowrap' gap={8}>
								<Icon icon='carbon:view-off' height={20} />
								{t('words.unpublish')}
							</Group>
						</UnstyledButton>
					</UnpublishReasonPopover>
				) : (
					<UnstyledButton
						disabled={isRemoteServicesRoute}
						className={classes.editBarButtonText}
						onClick={handlePublishToggle}
					>
						<Group wrap='nowrap' gap={8}>
							<Icon icon={data?.published ? 'carbon:view-off' : 'carbon:view-filled'} height={20} />
							{t(data?.published ? 'words.unpublish' : 'words.publish')}
						</Group>
					</UnstyledButton>
				)}
				{/* Re-triaging an already-unpublished org's reason shouldn't require cycling through
				Publish -> Unpublish first (which would briefly, actually publish it, and log a misleading "set
				to Published" note). Same popover as Unpublish above, but never touches `published`. */}
				{apiQuery.slug && data?.published === false && (
					<UnpublishReasonPopover
						slug={apiQuery.slug}
						currentReason={
							(data as { unpublishedReason?: OrgUnpublishedReason | null } | undefined)?.unpublishedReason
						}
						onSuccess={() => {
							apiUtils.organization.invalidate()
							apiUtils.component.EditModeBar.invalidate()
							// The mutation always writes a new InternalNote (typed or auto-generated fallback
							// text) - without this, a previously-opened notes drawer for this org keeps
							// showing its stale cache.
							apiUtils.internalNote.getAllForRecord.invalidate()
							statusUpdatedNotification()
						}}
					>
						<UnstyledButton disabled={isRemoteServicesRoute} className={classes.editBarButtonText}>
							<Group wrap='nowrap' gap={8}>
								<Icon icon='carbon:tag' height={20} />
								{t('words.set-status')}
							</Group>
						</UnstyledButton>
					</UnpublishReasonPopover>
				)}
				<UnstyledButton
					disabled={isRemoteServicesRoute}
					className={classes.editBarButtonText}
					onClick={handleDeleteToggle}
				>
					<Group wrap='nowrap' gap={8}>
						<Icon icon={data?.deleted ? 'fluent-mdl2:remove-from-trash' : 'carbon:trash-can'} height={20} />
						{t(data?.deleted ? 'words.restore' : 'words.delete')}
					</Group>
				</UnstyledButton>
			</Group>
			<Modal opened={deleteConfirmOpen} onClose={deleteConfirmHandler.close} centered>
				<Stack align='center'>
					<Text>{t(deleteConfirmKey)}</Text>
					<Group wrap='nowrap'>
						<Button variant={variant.Button.primaryLgRed} onClick={handleConfirmedDelete}>
							{t('words.delete')}
						</Button>
						<Button variant={variant.Button.secondaryLg} onClick={deleteConfirmHandler.close}>
							{t('words.cancel')}
						</Button>
					</Group>
				</Stack>
			</Modal>
		</Group>
	)
}

export const Navbar = () => {
	const { isEditMode } = useEditMode()
	const { t } = useTranslation('common')
	const variants = useCustomVariant()
	const router = useRouter()
	return (
		<>
			<MobileNav className={classes.mobileNav} />
			<Container className={classes.desktopNav} fluid maw='100%'>
				<Flex justify='space-between' align='center' pt={5}>
					<Link href='/' target='_self' py={8}>
						<Image
							src={InReachLogo}
							width={100}
							height={38}
							alt={t('inreach-logo', { defaultValue: 'InReach logo' })}
							style={{ margin: 0 }}
						/>
					</Link>
					<Group gap={40} wrap='nowrap' align='center'>
						<UserMenu />
						<Link href='https://www.google.com' target='_self' variant={variants.Link.inheritStyle}>
							<Button variant='accent' onClick={navbarEvent.safetyExit} id='safety-exit'>
								{!router.isFallback && t('safety-exit')}
							</Button>
						</Link>
					</Group>
				</Flex>
				{isEditMode ? <EditModeBar /> : null}
			</Container>
		</>
	)
}
