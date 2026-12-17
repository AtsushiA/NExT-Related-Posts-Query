import { __ } from '@wordpress/i18n';
import {
	BlockContextProvider,
	useBlockProps,
	useInnerBlocksProps,
	InspectorControls,
} from '@wordpress/block-editor';
import {
	PanelBody,
	RangeControl,
	SelectControl,
	CheckboxControl,
	Notice,
	Placeholder,
} from '@wordpress/components';
import { useState, useEffect, useMemo, useRef } from '@wordpress/element';
import { useSelect } from '@wordpress/data';
import apiFetch from '@wordpress/api-fetch';
import './editor.scss';

const TEMPLATE = [
	[
		'next/post-template',
		{},
		[
			[
				'core/group',
				{
					layout: { type: 'flex', orientation: 'vertical' },
				},
				[
					[ 'core/post-featured-image', { isLink: true } ],
					[ 'core/post-title', { level: 4, isLink: true } ],
					[
						'core/post-date',
						{
							// 連動先を指定しないと、ブロックを挿入した日時が固定で保存される。
							metadata: {
								bindings: {
									datetime: {
										source: 'core/post-data',
										args: { field: 'date' },
									},
								},
							},
						},
					],
					[ 'core/post-excerpt', { excerptLength: 20 } ],
				],
			],
		],
	],
];

export default function Edit( { attributes, setAttributes, context } ) {
	const { numberOfPosts, postType, taxonomies, orderby, order } = attributes;

	// Combined sort value used by the SelectControl: "orderby/order".
	const sortValue = `${ orderby }/${ order }`;
	const handleSortChange = ( value ) => {
		const [ newOrderby, newOrder ] = value.split( '/' );
		setAttributes( { orderby: newOrderby, order: newOrder } );
	};

	// 関連元の投稿を決める。テンプレートや同期パターンの編集中は、関連元になる投稿が無い。
	const { postId, postType: contextPostType } = context;
	const currentPostType =
		contextPostType && ! contextPostType.startsWith( 'wp_' )
			? contextPostType
			: 'post';
	const hasSourcePost =
		Number.isInteger( postId ) && contextPostType === currentPostType;

	// null は取得中を表す。
	const [ relatedPostIds, setRelatedPostIds ] = useState( null );

	const postTypes = useSelect(
		( select ) => select( 'core' ).getPostTypes( { per_page: -1 } ),
		[]
	);

	const targetPostType = postType || currentPostType;

	const sourceTaxonomies = useSelect(
		( select ) =>
			select( 'core' ).getTaxonomies( {
				type: currentPostType,
				per_page: -1,
			} ),
		[ currentPostType ]
	);

	const targetTaxonomies = useSelect(
		( select ) =>
			select( 'core' ).getTaxonomies( {
				type: targetPostType,
				per_page: -1,
			} ),
		[ targetPostType ]
	);

	const availableTaxonomies = useMemo( () => {
		// When a specific post type is selected, show that type's taxonomies so the
		// user can choose which taxonomy to use for cross-type relationship matching.
		// When auto (same as current post type), show the current post's taxonomies.
		if ( ! postType || postType === currentPostType ) {
			return sourceTaxonomies || [];
		}
		return targetTaxonomies || [];
	}, [ postType, currentPostType, sourceTaxonomies, targetTaxonomies ] );

	const postTypeOptions = useMemo( () => {
		const options = [
			{
				label: __(
					'Auto (current post type)',
					'next-related-posts-query'
				),
				value: '',
			},
		];
		if ( postTypes ) {
			postTypes
				.filter(
					( type ) =>
						type.viewable !== false && type.slug !== 'attachment'
				)
				.forEach( ( type ) => {
					options.push( { label: type.name, value: type.slug } );
				} );
		}
		return options;
	}, [ postTypes ] );

	// Reset taxonomy selection when post type changes to avoid stale selections
	// from a different post type's taxonomy list.
	const prevPostTypeRef = useRef( postType );
	useEffect( () => {
		if ( prevPostTypeRef.current !== postType ) {
			prevPostTypeRef.current = postType;
			setAttributes( { taxonomies: [] } );
		}
	}, [ postType, setAttributes ] );

	const taxonomiesKey = JSON.stringify( taxonomies );

	// 関連元の投稿があるときは、公開ページと同じ条件の関連投稿を取得する。
	useEffect( () => {
		if ( ! hasSourcePost ) {
			return;
		}

		const params = new URLSearchParams( { per_page: numberOfPosts } );
		if ( postType ) {
			params.set( 'post_type', postType );
		}
		if ( taxonomies.length > 0 ) {
			params.set( 'taxonomies', taxonomies.join( ',' ) );
		}
		params.set( 'orderby', orderby );
		params.set( 'order', order );

		// 設定を続けて変えたとき、古い条件の応答で上書きされるのを防ぐ。
		let isStale = false;
		apiFetch( {
			path: `/next-related-posts-query/v1/related/${ postId }?${ params.toString() }`,
		} )
			.then( ( posts ) => {
				if ( ! isStale ) {
					setRelatedPostIds( posts.map( ( { id } ) => id ) );
				}
			} )
			.catch( () => {
				if ( ! isStale ) {
					setRelatedPostIds( [] );
				}
			} );

		return () => {
			isStale = true;
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [
		hasSourcePost,
		postId,
		numberOfPosts,
		postType,
		taxonomiesKey,
		orderby,
		order,
	] );

	// 関連投稿を出せないときは、レイアウトを確認できるようサンプルの投稿を取得する。
	const hasNoRelatedPosts = hasSourcePost && relatedPostIds?.length === 0;
	const isSamplePreview = ! hasSourcePost || hasNoRelatedPosts;
	const { samplePosts, isLoadingSamplePosts } = useSelect(
		( select ) => {
			if ( ! isSamplePreview ) {
				return {};
			}
			const { getEntityRecords, hasFinishedResolution } =
				select( 'core' );
			const queryArgs = [
				'postType',
				targetPostType,
				{
					per_page: numberOfPosts,
					orderby,
					order: order.toLowerCase(),
					status: 'publish',
					exclude: hasSourcePost ? [ postId ] : [],
				},
			];
			return {
				samplePosts: getEntityRecords( ...queryArgs ),
				isLoadingSamplePosts: ! hasFinishedResolution(
					'getEntityRecords',
					queryArgs
				),
			};
		},
		[
			isSamplePreview,
			hasSourcePost,
			postId,
			targetPostType,
			numberOfPosts,
			orderby,
			order,
		]
	);

	// プレビューする投稿を next/post-template へ渡す。
	const templateContext = useMemo( () => {
		const samplePostIds = isLoadingSamplePosts
			? null
			: ( samplePosts || [] ).map( ( { id } ) => id );
		return {
			'next/relatedPostIds': isSamplePreview
				? samplePostIds
				: relatedPostIds,
			'next/relatedPostType': targetPostType,
		};
	}, [
		isSamplePreview,
		relatedPostIds,
		samplePosts,
		isLoadingSamplePosts,
		targetPostType,
	] );

	const handleTaxonomyChange = ( slug, checked ) => {
		if ( checked ) {
			setAttributes( { taxonomies: [ ...taxonomies, slug ] } );
		} else {
			setAttributes( {
				taxonomies: taxonomies.filter( ( t ) => t !== slug ),
			} );
		}
	};

	const blockProps = useBlockProps();

	const innerBlocksProps = useInnerBlocksProps(
		{},
		{
			template: TEMPLATE,
			templateLock: 'insert',
			allowedBlocks: [ 'next/post-template' ],
		}
	);

	return (
		<>
			<InspectorControls>
				<PanelBody
					title={ __( 'Query Settings', 'next-related-posts-query' ) }
				>
					{ isSamplePreview && (
						<div style={ { marginBottom: '16px' } }>
							<Notice status="info" isDismissible={ false }>
								{ __(
									'編集画面ではサンプルの投稿を表示しています。',
									'next-related-posts-query'
								) }
								{ __(
									'公開ページでは、表示中の記事の関連投稿が表示されます。',
									'next-related-posts-query'
								) }
							</Notice>
						</div>
					) }
					<SelectControl
						label={ __( 'Post Type', 'next-related-posts-query' ) }
						value={ postType }
						options={ postTypeOptions }
						onChange={ ( value ) =>
							setAttributes( { postType: value } )
						}
					/>
					{ availableTaxonomies.length > 0 && (
						<>
							<p
								style={ {
									marginBottom: '8px',
									fontWeight: 600,
								} }
							>
								{ __(
									'Taxonomies',
									'next-related-posts-query'
								) }
							</p>
							<p
								style={ {
									marginBottom: '8px',
									fontSize: '12px',
									color: '#757575',
								} }
							>
								{ __(
									'Leave all unchecked to use all taxonomies.',
									'next-related-posts-query'
								) }
							</p>
							{ availableTaxonomies.map( ( taxonomy ) => (
								<CheckboxControl
									key={ taxonomy.slug }
									label={ taxonomy.name }
									checked={ taxonomies.includes(
										taxonomy.slug
									) }
									onChange={ ( checked ) =>
										handleTaxonomyChange(
											taxonomy.slug,
											checked
										)
									}
								/>
							) ) }
						</>
					) }
				</PanelBody>
				<PanelBody
					title={ __(
						'Display Settings',
						'next-related-posts-query'
					) }
				>
					<RangeControl
						label={ __(
							'Number of posts',
							'next-related-posts-query'
						) }
						value={ numberOfPosts }
						onChange={ ( value ) =>
							setAttributes( { numberOfPosts: value } )
						}
						min={ 1 }
						max={ 12 }
					/>
					<SelectControl
						label={ __( '並び順', 'next-related-posts-query' ) }
						value={ sortValue }
						options={ [
							{
								label: __(
									'投稿順 (最新から)',
									'next-related-posts-query'
								),
								value: 'date/DESC',
							},
							{
								label: __(
									'投稿順 (過去から)',
									'next-related-posts-query'
								),
								value: 'date/ASC',
							},
							{
								label: __(
									'A → Z',
									'next-related-posts-query'
								),
								value: 'title/ASC',
							},
							{
								label: __(
									'Z → A',
									'next-related-posts-query'
								),
								value: 'title/DESC',
							},
						] }
						onChange={ handleSortChange }
					/>
				</PanelBody>
			</InspectorControls>

			<div { ...blockProps }>
				{ hasNoRelatedPosts && (
					<Placeholder
						icon="admin-post"
						label={ __(
							'NExT Related Posts',
							'next-related-posts-query'
						) }
						instructions={ [
							__(
								'No related posts found. Related posts will appear when this post shares categories or taxonomies with other published posts.',
								'next-related-posts-query'
							),
							__(
								'Sample posts are shown below so you can edit the layout.',
								'next-related-posts-query'
							),
						].join( ' ' ) }
					/>
				) }
				<BlockContextProvider value={ templateContext }>
					<div { ...innerBlocksProps } />
				</BlockContextProvider>
			</div>
		</>
	);
}
