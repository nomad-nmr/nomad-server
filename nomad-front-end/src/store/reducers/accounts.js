import * as actionTypes from '../actions/actionTypes'
import { message } from 'antd'

//keys of AccountsTable columns that can be hidden by the user
const ALL_ACCOUNTS_COLUMNS = ['groupName', 'grantCode', 'instruments', 'totalCost', 'samplesCount']

const initialState = {
  loading: false,
  costsTableData: [],
  costDrawerVisible: false,
  tableHeader: '',
  costingData: [],
  type: 'Grants',
  grantsData: [],
  showSetGrants: false,
  setGrantsShowArchived: false,
  showAddGrant: false,
  noGrantsAlert: {},
  descriptionSearchValue: '',
  groupName: undefined,
  showZeroValues: false,
  showArchived: false,
  selectedArchivedGrants: [],
  visibleColumns: ALL_ACCOUNTS_COLUMNS
}

const reducer = (state = initialState, { type, payload }) => {
  switch (type) {
    case actionTypes.FETCH_COSTS_START:
      return { ...state, loading: true }

    case actionTypes.FETCH_COSTS_SUCCESS:
      return {
        ...state,
        costsTableData: payload.tableData,
        groupName: payload.groupName,
        loading: false
      }

    case actionTypes.RESET_COSTS_TABLE:
      return {
        ...state,
        costsTableData: [],
        noGrantsAlert: {},
        type: 'Grants',
        groupName: undefined,
        showZeroValues: false,
        showArchived: false,
        selectedArchivedGrants: [],
        visibleColumns: ALL_ACCOUNTS_COLUMNS
      }

    case actionTypes.TOGGLE_COSTING_DRAWER:
      return { ...state, costDrawerVisible: !state.costDrawerVisible }

    case actionTypes.TOGGLE_SET_GRANTS_TABLE:
      return { ...state, showSetGrants: !state.showSetGrants, setGrantsShowArchived: false }

    case actionTypes.TOGGLE_SET_GRANTS_SHOW_ARCHIVED:
      return { ...state, setGrantsShowArchived: !state.setGrantsShowArchived }

    case actionTypes.TOGGLE_ADD_GRANT_MODAL:
      return { ...state, showAddGrant: !state.showAddGrant }

    case actionTypes.SET_TABLE_HEADER:
      return { ...state, tableHeader: payload }

    case actionTypes.SEARCH_DESCRIPTION:
      return { ...state, descriptionSearchValue: payload }

    case actionTypes.FETCH_INSTRUMENTS_COSTING_SUCCESS:
      return { ...state, costingData: payload }

    case actionTypes.UPDATE_INSTRUMENTS_COSTING_SUCCESS:
      message.success('Costing for instruments was updated')
      return { ...state }

    case actionTypes.SET_ACCOUNTS_TYPE:
      return {
        ...state,
        type: payload,
        costsTableData: [],
        noGrantsAlert: {},
        groupName: undefined,
        showZeroValues: false,
        showArchived: false,
        selectedArchivedGrants: []
      }

    case actionTypes.POST_GRANT_SUCCESS:
      return { ...state, grantsData: [...state.grantsData, payload] }

    case actionTypes.GET_GRANTS_SUCCESS:
      return { ...state, grantsData: payload }

    case actionTypes.DELETE_GRANT_SUCCESS:
      const newGrants = state.grantsData.filter(i => i._id !== payload.grantId)
      return { ...state, grantsData: newGrants }

    case actionTypes.UPDATE_GRANT_SUCCESS:
      const index = state.grantsData.findIndex(grant => grant._id === payload._id)
      const updatedGrants = [...state.grantsData]
      updatedGrants[index] = payload
      return { ...state, grantsData: updatedGrants }

    case actionTypes.ARCHIVE_GRANT_SUCCESS: {
      const index = state.grantsData.findIndex(grant => grant._id === payload._id)
      const updatedGrants = [...state.grantsData]
      updatedGrants[index] = payload
      return { ...state, grantsData: updatedGrants }
    }

    case actionTypes.FETCH_GRANTS_COSTS_SUCCESS:
      return {
        ...state,
        costsTableData: payload.grantsCosts,
        noGrantsAlert: payload.noGrantsData,
        loading: false
      }

    case actionTypes.TOGGLE_SHOW_ZERO_VALUES:
      return { ...state, showZeroValues: !state.showZeroValues }

    case actionTypes.TOGGLE_SHOW_ARCHIVED: {
      const showArchived = !state.showArchived
      return {
        ...state,
        showArchived,
        // turning it on reveals every archived grant; the user can still hide the
        // uncosted ones with the Show Zero Values switch
        showZeroValues: showArchived ? true : state.showZeroValues,
        selectedArchivedGrants: [],
        costsTableData: [],
        noGrantsAlert: {}
      }
    }

    case actionTypes.SET_SELECTED_ARCHIVED_GRANTS:
      return { ...state, selectedArchivedGrants: payload }

    case actionTypes.SET_ACCOUNTS_VISIBLE_COLUMNS:
      return { ...state, visibleColumns: payload }

    default:
      return state
  }
}

export default reducer
