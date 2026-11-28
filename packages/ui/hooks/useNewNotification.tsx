import { Group, Text, useMantineTheme } from '@mantine/core'
import { type NotificationData, showNotification } from '@mantine/notifications'
import Link, { type LinkProps } from 'next/link'

import { Icon } from '~ui/icon'
import { commonTheme } from '~ui/theme/common'

import classes from './useNewNotification.module.css'

export const iconList = {
	heartFilled: { code: 'carbon:favorite-filled', color: undefined },
	heartEmpty: { code: 'carbon:favorite', color: undefined },
	info: { code: 'carbon:information-filled', color: commonTheme.other.colors.secondary.cornflower },
	warning: { code: 'carbon:warning-filled', color: commonTheme.other.colors.tertiary.red },
	added: { code: 'carbon:add-filled', color: undefined },
	deleted: { code: 'carbon:delete', color: undefined },
	success: { code: 'carbon:checkmark-filled', color: commonTheme.other.colors.primary.allyGreen },
} as const

export const InstantFeedback = ({ displayText, link }: NotificationInnerProps) => {
	const theme = useMantineTheme()

	return (
		<Group justify='space-between' gap='lg'>
			<Text c={theme.other.colors.secondary.white} fw={theme.other.fontWeight.semibold}>
				{displayText}
			</Text>
			{link && (
				<Text
					component={Link}
					href={link.href}
					style={{ color: theme.other.colors.tertiary.lightBlue }}
					fw={theme.other.fontWeight.semibold}
				>
					{link.text}
				</Text>
			)}
		</Group>
	)
}

/**
 * It takes in a props object, and returns a function that shows a notification with the props
 *
 * @example Usage:
 *
 * ```ts
 * const showNotification = useNewNotification({ icon, displayTextKey, link })
 * return <Button onClick={() => showNotification()}>Click to activate notification</Button>
 * ```
 *
 * @returns A function that shows a notification
 */
export const useNewNotification = ({ icon, ...others }: UseNotificationProps) => {
	const iconStyle = { color: iconList[icon].color }

	const displayIcon = <Icon icon={iconList[icon].code} style={iconStyle} height={24} />

	const notificationProps: NotificationData = {
		message: <InstantFeedback {...others} />,
		icon: displayIcon,
		radius: 'lg',
		// `mih`, not `h` - a fixed height clipped longer messages (e.g. useRevalidatePage's failure text)
		// instead of letting the notification grow to fit them. `mih` keeps short messages the same size
		// as before while letting longer ones wrap onto more than one line.
		mih: 48,
		classNames: { root: classes.notificationBg, icon: classes.iconBg },
		autoClose: 5000,
	}
	return () => showNotification(notificationProps)
}

type Optional<T, K extends keyof T> = Pick<Partial<T>, K> & Omit<T, K>

export type NotificationInnerProps = Optional<UseNotificationProps, 'icon'>

export type UseNotificationProps = {
	/** Text to display */
	displayText: string
	/** Display icon */
	icon: keyof typeof iconList
	/**
	 * @param href - URL
	 * @param text - Text to display
	 */
	link?: {
		/** URL */
		href: LinkProps['href']
		/** Text to display */
		text: string
	}
}
