import { __ } from '@wordpress/i18n';
import {
	BlockContextProvider,
	useBlockProps,
	useInnerBlocksProps,
	InspectorControls,
	BlockControls,
	store as blockEditorStore,
	// 安定版の API が無く、コアの投稿テンプレートブロックもこれを使っている。
	// eslint-disable-next-line @wordpress/no-unsafe-wp-apis
	__experimentalUseBlockPreview as useBlockPreview,
} from '@wordpress/block-editor';
import {
	PanelBody,
	RangeControl,
	Spinner,
	ToggleControl,
	ToolbarGroup,
	ToolbarButton,
} from '@wordpress/components';
import { list, grid } from '@wordpress/icons';
import { memo, useMemo, useState } from '@wordpress/element';
import { useSelect } from '@wordpress/data';

// 表示する投稿が無いときに渡す情報。空で上書きしないと、編集中の記事自身がカードに表示される。
const EMPTY_ITEM_CONTEXT = { postId: undefined, queryId: 1 };

/**
 * 投稿1件分の要素に付けるクラス名を返す。
 *
 * @param {boolean} isLink カード全体をリンクにするかどうか。
 * @return {string} クラス名。
 */
function getItemClassName( isLink ) {
	const className = 'wp-block-next-post-template__editor-item';
	// 公開ページでは、ブロックリンクが無効のときだけ中身の高さが行内でそろう。
	return isLink ? className : `${ className } is-stretched`;
}

/**
 * 保存形式のブロック間隔を CSS の値に変換する。render.php と同じ変換にそろえること。
 *
 * @param {string|undefined} blockGap ブロック間隔（例: "var:preset|spacing|30"）。
 * @return {string|undefined} CSS の値。未設定の場合は undefined。
 */
function getGapCSSValue( blockGap ) {
	return (
		blockGap?.replace(
			/^var:preset\|([^|]+)\|(.+)$/,
			'var(--wp--preset--$1--$2)'
		) || undefined
	);
}

/**
 * 編集できる投稿1件分を表示する。
 *
 * @param {Object} props
 * @param {string} props.className クラス名。
 */
function EditableItem( { className } ) {
	const innerBlocksProps = useInnerBlocksProps(
		{ className },
		{ templateLock: false }
	);
	return <div { ...innerBlocksProps } />;
}

/**
 * 投稿1件分のプレビューを表示する。選択すると、その投稿が編集対象に切り替わる。
 *
 * @param {Object}   props
 * @param {Object[]} props.blocks    プレビューするブロック。
 * @param {string}   props.className クラス名。
 * @param {number}   props.postId    投稿 ID。
 * @param {boolean}  props.isHidden  編集中の投稿として表示済みのため隠すかどうか。
 * @param {Function} props.onSelect  投稿 ID を受け取り、編集対象を切り替える関数。
 */
function PreviewItem( { blocks, className, postId, isHidden, onSelect } ) {
	const blockPreviewProps = useBlockPreview( {
		blocks,
		props: { className },
	} );
	const handleSelect = () => onSelect( postId );

	return (
		<div
			{ ...blockPreviewProps }
			tabIndex={ 0 }
			role="button"
			onClick={ handleSelect }
			onKeyPress={ handleSelect }
			style={ { display: isHidden ? 'none' : undefined } }
		/>
	);
}

const MemoizedPreviewItem = memo( PreviewItem );

export default function Edit( {
	attributes,
	setAttributes,
	clientId,
	context,
} ) {
	const { layout = {}, isLink = false, style } = attributes;
	const layoutType = layout.type || 'grid';
	const columnCount = layout.columnCount || 3;
	const gap = getGapCSSValue( style?.spacing?.blockGap );

	// 列数と間隔を公開ページ（render.php）と同じ指定にする。
	const previewStyle = useMemo( () => {
		const gapStyle = gap ? { '--next-post-template--gap': gap } : {};
		if ( layoutType === 'flex' ) {
			return { display: 'flex', flexDirection: 'column', ...gapStyle };
		}
		return {
			display: 'grid',
			gridTemplateColumns: `repeat(${ columnCount }, minmax(0, 1fr))`,
			...gapStyle,
		};
	}, [ layoutType, columnCount, gap ] );

	const blockProps = useBlockProps( { style: previewStyle } );
	const itemClassName = getItemClassName( isLink );

	const blocks = useSelect(
		( select ) => select( blockEditorStore ).getBlocks( clientId ),
		[ clientId ]
	);

	// 投稿ごとに、タイトルや日付などのブロックへ渡す情報を作る。
	const relatedPostIds = context[ 'next/relatedPostIds' ];
	const relatedPostType = context[ 'next/relatedPostType' ];
	const itemContexts = useMemo(
		() =>
			( relatedPostIds || [] ).map( ( postId ) => ( {
				postId,
				postType: relatedPostType,
				// 0 以外の数値を渡さないと、カード内のタイトルや日付から元の投稿を書き換えられてしまう。
				queryId: 1,
			} ) ),
		[ relatedPostIds, relatedPostType ]
	);

	// 編集対象の投稿を決める。選択した投稿が一覧から消えたら先頭に戻す。
	const [ selectedPostId, setSelectedPostId ] = useState();
	const activePostId = relatedPostIds?.includes( selectedPostId )
		? selectedPostId
		: relatedPostIds?.[ 0 ];

	return (
		<>
			<BlockControls group="block">
				<ToolbarGroup>
					<ToolbarButton
						icon={ list }
						label={ __( 'List view', 'next-related-posts-query' ) }
						isPressed={ layoutType === 'flex' }
						onClick={ () =>
							setAttributes( {
								layout: {
									type: 'flex',
									orientation: 'vertical',
								},
							} )
						}
					/>
					<ToolbarButton
						icon={ grid }
						label={ __( 'Grid view', 'next-related-posts-query' ) }
						isPressed={ layoutType === 'grid' }
						onClick={ () =>
							setAttributes( {
								layout: {
									type: 'grid',
									columnCount,
								},
							} )
						}
					/>
				</ToolbarGroup>
			</BlockControls>

			<InspectorControls>
				<PanelBody title={ __( 'Layout', 'next-related-posts-query' ) }>
					{ layoutType === 'grid' && (
						<RangeControl
							label={ __(
								'Columns',
								'next-related-posts-query'
							) }
							value={ columnCount }
							onChange={ ( value ) =>
								setAttributes( {
									layout: {
										type: 'grid',
										columnCount: value,
									},
								} )
							}
							min={ 1 }
							max={ 4 }
						/>
					) }
					<ToggleControl
						label={ __(
							'ブロックリンクを使用する',
							'next-related-posts-query'
						) }
						help={
							isLink
								? __(
										'各投稿カード全体がリンクになります。',
										'next-related-posts-query'
								  )
								: __(
										'有効にすると投稿カード全体がクリッカブルになります。',
										'next-related-posts-query'
								  )
						}
						checked={ isLink }
						onChange={ ( value ) =>
							setAttributes( { isLink: value } )
						}
					/>
				</PanelBody>
			</InspectorControls>

			<div { ...blockProps }>
				{ ! relatedPostIds && <Spinner /> }
				{ relatedPostIds?.length === 0 && (
					<BlockContextProvider value={ EMPTY_ITEM_CONTEXT }>
						<EditableItem className={ itemClassName } />
					</BlockContextProvider>
				) }
				{ itemContexts.map( ( itemContext ) => (
					<BlockContextProvider
						key={ itemContext.postId }
						value={ itemContext }
					>
						{ itemContext.postId === activePostId && (
							<EditableItem className={ itemClassName } />
						) }
						<MemoizedPreviewItem
							blocks={ blocks }
							className={ itemClassName }
							postId={ itemContext.postId }
							isHidden={ itemContext.postId === activePostId }
							onSelect={ setSelectedPostId }
						/>
					</BlockContextProvider>
				) ) }
			</div>
		</>
	);
}
