import React, { useEffect, useRef, useState, Fragment } from 'react'
import { connect } from 'react-redux'
import { Empty, Drawer, Modal, Button } from 'antd'

import AccountsForm from '../../components/AccountsComponents/AccountsForm'
import GrantForm from '../../components/AccountsComponents/GrantForm'
import AccountsTable from '../../components/AccountsComponents/AccountsTable'
import CostingTable from '../../components/AccountsComponents/CostingTable'
import SetGrantsTable from '../../components/AccountsComponents/SetGrantsTable'
import GrantsCostsTable from '../../components/AccountsComponents/GrantsCostsTable'

import {
  fetchCosts,
  fetchGroupList,
  fetchUserList,
  fetchInstrumentsCosting,
  resetCostsTable,
  setAccountsType,
  toggleCostingDrawer,
  updateInstrumentsCosting,
  postGrant,
  fetchGrants,
  deleteGrant,
  updateGrant,
  archiveGrant,
  fetchGrantsCosts,
  toggleAddGrantModal,
  toggleShowZeroValues,
  setSelectedArchivedGrants,
  setAccountsVisibleColumns
} from '../../store/actions'

import classes from './Accounts.module.css'

const Accounts = props => {
  const {
    fetchGrpList,
    authToken,
    grpList,
    descriptionSearchValue,
    tableData,
    resetTable,
    fetchCosting,
    accountsType,
    showZeroValues,
    tglShowZeroValues,
    showArchived,
    selectedArchivedGrants
  } = props

  const [usrGrpTags, setUsrGrpTags] = useState([])

  const formRef = useRef({})

  useEffect(() => {
    fetchGrpList(authToken, false)
    fetchCosting(authToken)
    if (accountsType === 'Grants') {
      props.fetchGrants(authToken)
      if (showArchived) {
        props.fetchGrantsCosts(authToken, { showArchived: true, archivedGrants: '' })
      }
    }
    return () => {
      resetTable()
    }
  }, [authToken, fetchGrpList, resetTable, fetchCosting])

  useEffect(() => {
    window.scrollTo(0, 0)
  })

  const getFilteredTableData = () => {
    if (showZeroValues || tableData.length === 0) {
      return tableData
    }
    return tableData.filter(row => row.totalCost !== 0)
  }
  const filteredTableData = getFilteredTableData()


  const tableElement =
    filteredTableData.length === 0 ? (
      <Empty />
    ) : accountsType === 'Grants' ? (
      <GrantsCostsTable
        data={filteredTableData}
        alertData={props.noGrantsData}
        showArchived={showArchived}
        selectedArchivedGrants={selectedArchivedGrants}
        onSelectionChange={props.setSelectedArchivedGrants}
      />
    ) : (
      <AccountsTable
        data={filteredTableData}
        header={props.tblHeader}
        visibleColumns={props.visibleColumns}
        onVisibleColumnsChange={props.setVisibleColumns}
      />
    )

  const grantFormElement = (
    <div className={classes.GrantsForm}>
      <GrantForm
        onClose={props.tglGrantForm}
        groupList={grpList}
        fetchUserList={props.fetchUsrList}
        userList={props.usrList}
        authToken={props.authToken}
        onAdd={props.addGrant}
        formRef={formRef}
        tagsState={usrGrpTags}
        setTagsState={setUsrGrpTags}
        onUpdate={props.updateGrant}
        tableData={props.grantsData}
      />
    </div>
  )

  const accountsFormElement = (
    <div className={classes.AccountsForm}>
      <AccountsForm
        groupList={grpList}
        loading={props.loading}
        resetHandler={resetTable}
        typeHandler={props.setAccountsType}
        type={accountsType}
        getCosts={props.fetchCostsData}
        getGrantsCosts={props.fetchGrantsCosts}
        token={authToken}
        showArchived={showArchived}
        selectedArchivedGrants={selectedArchivedGrants}
      />
    </div>
  )

  return (
    <Fragment>
      {props.setGrantsVisible ? (
        <Fragment>
          <SetGrantsTable
            data={props.grantsData}
            deleteHandler={props.delGrant}
            archiveHandler={props.archiveGrant}
            token={authToken}
            searchTerm={descriptionSearchValue}
            showArchived={props.setGrantsShowArchived}
            formHandler={props.tglGrantForm}
            formRef={formRef}
            setTagsState={setUsrGrpTags}
          />
          <Modal
            title='Add/Edit Grant'
            width={950}
            closable={false}
            placement='right'
            open={props.grantFormVisible}
            onCancel={props.tglGrantForm}
            footer={null}
          >
            {grantFormElement}
          </Modal>
        </Fragment>
      ) : (
        <div>
          {accountsFormElement}
          {tableElement}
        </div>
      )}

      <Drawer
        title='Set Costing for Instruments'
        placement='top'
        closable={true}
        open={props.costDrwVisible}
        onClose={props.tglCostDrawer}
        height={300}
      >
        {props.instrumentsCosting.length > 0 && (
          <CostingTable
            resetTable={resetTable}
            fetchDataHandler={props.fetchCosting}
            updateDataHandler={props.updateCosting}
            token={props.authToken}
            costingData={props.instrumentsCosting}
          />
        )}
      </Drawer>
    </Fragment>
  )
}

const mapStateToProps = state => ({
  authToken: state.auth.token,
  grpList: state.groups.groupList,
  usrList: state.users.userList,
  loading: state.accounts.loading,
  tableData: state.accounts.costsTableData,
  costDrwVisible: state.accounts.costDrawerVisible,
  tblHeader: state.accounts.tableHeader,
  instrumentsCosting: state.accounts.costingData,
  accountsType: state.accounts.type,
  grantsData: state.accounts.grantsData,
  descriptionSearchValue: state.accounts.descriptionSearchValue,
  setGrantsVisible: state.accounts.showSetGrants,
  setGrantsShowArchived: state.accounts.setGrantsShowArchived,
  grantFormVisible: state.accounts.showAddGrant,
  noGrantsData: state.accounts.noGrantsAlert,
  showZeroValues: state.accounts.showZeroValues,
  showArchived: state.accounts.showArchived,
  selectedArchivedGrants: state.accounts.selectedArchivedGrants,
  visibleColumns: state.accounts.visibleColumns
})

const mapDispatchToProps = dispatch => ({
  fetchGrpList: (token, showInactive) => dispatch(fetchGroupList(token, showInactive)),
  fetchUsrList: (token, groupId, showInactive) =>
    dispatch(fetchUserList(token, groupId, showInactive)),
  fetchCostsData: (token, searchParams) => dispatch(fetchCosts(token, searchParams)),
  fetchCosting: token => dispatch(fetchInstrumentsCosting(token)),
  updateCosting: (token, data) => dispatch(updateInstrumentsCosting(token, data)),
  resetTable: () => dispatch(resetCostsTable()),
  tglCostDrawer: () => dispatch(toggleCostingDrawer()),
  setAccountsType: type => dispatch(setAccountsType(type)),
  addGrant: (token, data) => dispatch(postGrant(token, data)),
  fetchGrants: token => dispatch(fetchGrants(token)),
  delGrant: (token, id) => dispatch(deleteGrant(token, id)),
  updateGrant: (token, data) => dispatch(updateGrant(token, data)),
  archiveGrant: (token, id) => dispatch(archiveGrant(token, id)),
  fetchGrantsCosts: (token, data) => dispatch(fetchGrantsCosts(token, data)),
  tglGrantForm: () => dispatch(toggleAddGrantModal()),
  tglShowZeroValues: () => dispatch(toggleShowZeroValues()),
  setSelectedArchivedGrants: ids => dispatch(setSelectedArchivedGrants(ids)),
  setVisibleColumns: list => dispatch(setAccountsVisibleColumns(list))
})

export default connect(mapStateToProps, mapDispatchToProps)(Accounts)
